"""Start a clean cluster, onboard, export/restore, and verify persistence after restart."""
import argparse
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading
import urllib.request
import urllib.error

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--packaged", action="store_true")
    parser.add_argument("--pg-bin", default=os.environ.get("ZAMZAM_PG_BIN", str(ROOT / "build/postgresql/pgsql/bin")))
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="zamzam-smoke-") as directory:
        for first in (True, False):
            binary = "zamzam-backend.exe" if os.name == "nt" else "zamzam-backend"
            command = ([str(ROOT / "build/runtime/zamzam-backend" / binary)] if args.packaged
                       else [sys.executable, str(ROOT / "backend/desktop_runtime.py")])
            command += ["--data-dir", directory, "--pg-bin", args.pg_bin, "--frontend-dir", str(ROOT / "frontend/dist")]
            process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                       text=True, env={**os.environ, "ZAMZAM_SESSION_TOKEN": "isolated-smoke-token"})
            messages = queue.Queue()
            def read_output():
                for line in process.stdout:
                    messages.put(line)
                messages.put(None)
            threading.Thread(target=read_output, daemon=True).start()
            origin = None
            try:
                while not origin:
                    line = messages.get(timeout=180)
                    if line is None:
                        raise RuntimeError("Runtime exited before it became ready")
                    print(line.rstrip(), flush=True)
                    try:
                        event = json.loads(line)
                        if event.get("event") == "ready":
                            origin = event["url"]
                    except ValueError:
                        pass
                    if process.poll() is not None:
                        raise RuntimeError("Runtime exited before it became ready")
                token = None
                def request(path, body=None, capability=True):
                    headers = {"Content-Type": "application/json"}
                    if capability:
                        headers["X-Zamzam-Desktop"] = "isolated-smoke-token"
                    if token:
                        headers["Authorization"] = f"Bearer {token}"
                    data = json.dumps(body).encode() if body is not None else None
                    with urllib.request.urlopen(urllib.request.Request(origin + path, data=data, headers=headers), timeout=30) as response:
                        return json.load(response)
                assert request("/api/v1/desktop/workspace/")["needs_setup"] == first
                if first:
                    request("/api/v1/desktop/workspace/", {"business_name": "Smoke Test", "username": "smoke-owner", "password": "StrongOwnerPassword!123", "settings_pin": "5678"})
                auth = request("/api/v1/auth/login/", {"username": "smoke-owner", "password": "StrongOwnerPassword!123"})
                token = auth["access"]
                backup = request("/api/v1/desktop/backups/export/")
                assert backup["format"] == "zamzam-desktop-json" and backup["record_count"] > 0
                assert request("/api/v1/database/stats/")["is_connected"]
                try:
                    request("/api/v1/desktop/workspace/", capability=False)
                    raise AssertionError("Unguarded workspace access")
                except urllib.error.HTTPError as exc:
                    assert exc.code == 403
                # Also exercise restore on real PostgreSQL via the production API.
                import requests
                response = requests.post(origin + "/api/v1/desktop/backups/restore/",
                    headers={"X-Zamzam-Desktop": "isolated-smoke-token", "Authorization": f"Bearer {token}"},
                    data={"password": "StrongOwnerPassword!123", "confirmation": "RESTORE"},
                    files={"file": ("backup.json", json.dumps(backup), "application/json")}, timeout=30)
                assert response.status_code == 200, response.text
                assert request("/api/v1/auth/login/", {"username": "smoke-owner", "password": "StrongOwnerPassword!123"})["access"]
            finally:
                process.stdin.close()
                try:
                    process.wait(timeout=60)
                except subprocess.TimeoutExpired:
                    process.terminate(); process.wait(timeout=20)
                if process.returncode != 0:
                    raise RuntimeError(f"Runtime failed with exit status {process.returncode}")
    print("PASS: clean PostgreSQL startup, owner setup, login, JSON export/restore, capability boundary and restart persistence")


if __name__ == "__main__":
    main()
