"""Own the private PostgreSQL cluster, local HTTP server and backup scheduler."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import uuid


def available_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _ensure_windows_acl(path: Path, recursive: bool = False):
    if os.name != "nt":
        return
    flags = subprocess.CREATE_NO_WINDOW
    who = subprocess.run(["whoami"], capture_output=True, text=True, creationflags=flags)
    user = who.stdout.strip()
    if who.returncode == 0 and user:
        cmd = ["icacls", str(path), "/grant", f"{user}:(OI)(CI)F", "/Q"]
        if recursive:
            cmd.insert(-1, "/T")
        subprocess.run(cmd, capture_output=True, text=True, check=False, creationflags=flags)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--pg-bin", required=True)
    parser.add_argument("--frontend-dir", required=True)
    parser.add_argument("--standalone", action="store_true", help="Stop on Ctrl+C instead of parent stdin EOF")
    args = parser.parse_args()
    root = Path(args.data_dir).resolve()
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    _ensure_windows_acl(root, recursive=not (root / "database" / "PG_VERSION").exists())
    from filelock import FileLock
    with FileLock(str(root / "workspace.lock"), timeout=0):
        run(args, root)


def run(args, root):
    config_path = root / "workspace.json"
    if config_path.exists():
        config = json.loads(config_path.read_text())
    else:
        if (root / "database").exists():
            raise RuntimeError("Workspace credentials are missing. Restore workspace.json before opening this database.")
        config = {"id": uuid.uuid4().hex, "django_secret": secrets.token_urlsafe(64),
                  "db_password": secrets.token_urlsafe(48)}
        with config_path.open("x") as stream:
            os.chmod(config_path, 0o600)
            json.dump(config, stream)
            stream.flush(); os.fsync(stream.fileno())
    token = os.environ.get("ZAMZAM_SESSION_TOKEN") or secrets.token_urlsafe(48)
    port = available_port()
    os.environ.update({"DJANGO_SETTINGS_MODULE": "config.settings.desktop", "DJANGO_ENV": "desktop",
                       "ZAMZAM_DATA_DIR": str(root), "ZAMZAM_PG_PORT": str(port),
                       "ZAMZAM_SESSION_TOKEN": token, "ZAMZAM_FRONTEND_DIR": str(Path(args.frontend_dir).resolve())})
    pg_bin = Path(args.pg_bin).resolve()
    suffix = ".exe" if os.name == "nt" else ""
    env = {**os.environ, "PGPASSWORD": config["db_password"], "PGCONNECT_TIMEOUT": "10"}
    # Keep provider credentials out of command lines and logs.
    def pg(name, *arguments, check=True, capture=True):
        # Do not attach stdout/stderr pipes when spawning the background PostgreSQL daemon:
        # on Windows postgres.exe inherits pipe handles and causes subprocess.run to hang.
        io_kwargs = (
            {"capture_output": True, "text": True}
            if capture
            else {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        )
        result = subprocess.run([str(pg_bin / (name + suffix)), *map(str, arguments)],
                                env=env, timeout=120,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                                **io_kwargs)
        if check and result.returncode:
            if capture and result.stderr:
                print(result.stderr, file=sys.stderr, flush=True)
            elif not capture and (root / "postgres.log").exists():
                print((root / "postgres.log").read_text(errors="replace")[-4000:], file=sys.stderr, flush=True)
            raise RuntimeError(f"PostgreSQL {name} failed. See the desktop log.")
        return result
    cluster = root / "database"
    started = False
    server = None
    stop = threading.Event()
    try:
        if not (cluster / "PG_VERSION").exists():
            if cluster.exists():
                raise RuntimeError("The database folder is incomplete. Keep it for recovery before creating a new workspace.")
            stage = root / "database-initializing"
            if stage.exists():
                shutil.rmtree(stage)
            password_file = root / ".init-password"
            try:
                with password_file.open("w") as stream:
                    os.chmod(password_file, 0o600)
                    stream.write(config["db_password"])
                pg("initdb", "-D", stage, "-U", "zamzam", "--pwfile", password_file,
                   "--auth-host=scram-sha-256", "--auth-local=scram-sha-256", "--encoding=UTF8", "--locale=C")
                stage.rename(cluster)
            finally:
                password_file.unlink(missing_ok=True)
        # An orphan cluster from a previous forced exit is stopped before reuse.
        # Never manipulate a server outside this app-owned data directory.
        if pg("pg_ctl", "-D", cluster, "status", check=False).returncode == 0:
            pg("pg_ctl", "-D", cluster, "-m", "fast", "-w", "stop")
        # Quoted paths never enter a shell. These postgres options contain no user data.
        options = f"-h 127.0.0.1 -p {port} -c max_connections=30"
        if os.name != "nt":
            options += " -c unix_socket_directories=''"
        pg("pg_ctl", "-D", cluster, "-l", root / "postgres.log", "-o", options, "-w", "start", capture=False)
        started = True
        import psycopg2
        connection = psycopg2.connect(host="127.0.0.1", port=port, user="zamzam", password=config["db_password"], dbname="postgres")
        try:
            connection.autocommit = True
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1 FROM pg_database WHERE datname = 'zamzam'")
                if not cursor.fetchone():
                    cursor.execute("CREATE DATABASE zamzam")
        finally:
            connection.close()
        import django
        django.setup()
        from django.core.management import call_command
        call_command("migrate", interactive=False, verbosity=0)
        try:
            from apps.customers.services import reconcile_all_customer_balances
            reconcile_all_customer_balances()
        except Exception:
            pass
        from django.core.wsgi import get_wsgi_application
        from waitress import create_server
        server = create_server(get_wsgi_application(), host="127.0.0.1", port=0, threads=6,
                               max_request_body_size=128 * 1024 * 1024, clear_untrusted_proxy_headers=True)
        from apps.desktop.backups import worker
        threading.Thread(target=worker, args=(stop,), daemon=True, name="hourly-json-backup").start()
        threading.Thread(target=server.run, daemon=True, name="local-api").start()
        print(json.dumps({"event": "ready", "url": f"http://127.0.0.1:{server.effective_port}"}), flush=True)
        if not args.standalone:
            def watch_parent():
                sys.stdin.buffer.read(1)
                stop.set()
            threading.Thread(target=watch_parent, daemon=True, name="parent-watch").start()
        for sig in (signal.SIGINT, signal.SIGTERM):
            signal.signal(sig, lambda *_: stop.set())
        stop.wait()
    finally:
        stop.set()
        if server:
            server.task_dispatcher.shutdown(timeout=30)
            server.close()
        if started:
            pg("pg_ctl", "-D", cluster, "-m", "fast", "-w", "stop", check=False)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Desktop startup failed: {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        raise SystemExit(1)
