"""Assemble Windows binaries without executing them on the build host."""
import hashlib
import json
import shutil
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
RUNTIME = BUILD / "runtime-windows" / "zamzam-backend"
DOWNLOADS = BUILD / "downloads"
DOWNLOADS.mkdir(parents=True, exist_ok=True)
MANIFEST = []


def download(url, name, expected=None):
    path = DOWNLOADS / name
    if not path.exists():
        print(f"Downloading {name}", flush=True)
        temporary = path.with_suffix(".part")
        with urllib.request.urlopen(url, timeout=120) as source, temporary.open("wb") as target:
            shutil.copyfileobj(source, target)
        temporary.replace(path)
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if expected and digest != expected:
        raise RuntimeError(f"Published checksum mismatch for {name}")
    MANIFEST.append({"file": name, "source": url, "sha256": digest,
                     "published_checksum_verified": bool(expected)})
    return path


def extract(archive, destination):
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as bundle:
        for member in bundle.infolist():
            if not (destination / member.filename).resolve().is_relative_to(destination.resolve()):
                raise RuntimeError("Unsafe archive path")
        bundle.extractall(destination)


def main():
    python = download("https://www.python.org/ftp/python/3.14.10/python-3.14.10-embed-amd64.zip",
                      "python-3.14.10-embed-amd64.zip",
                      "90905e64a840557d8c1bc4f5b74db3d7ee85e3ffb217611cac1c7813acea4159")
    pg = download("https://get.enterprisedb.com/postgresql/postgresql-17.12-3-windows-x64-binaries.zip",
                  "postgresql-17.12-3-windows-x64-binaries.zip",
                  "6ae2465747d38647b156ad2465b16a3e463e88e4b22bd8e154333144c7b04ef4")
    vc = download("https://aka.ms/vc14/vc_redist.x64.exe", "vc_redist.x64.exe")
    shutil.copy2(vc, BUILD / "vc_redist.x64.exe")
    if RUNTIME.exists():
        shutil.rmtree(RUNTIME)
    extract(python, RUNTIME)
    extract(pg, BUILD / "postgresql")
    libraries = RUNTIME / "Lib/site-packages"
    libraries.mkdir(parents=True)
    wheels = list((BUILD / "win-wheels").glob("*.whl"))
    if len(wheels) < 30:
        raise RuntimeError("Download all Windows dependency wheels first.")
    for wheel in wheels:
        # Reject accidental macOS/Linux/native wheels from the host environment.
        if not wheel.name.endswith(("-any.whl", "-win_amd64.whl")):
            raise RuntimeError(f"Non-Windows dependency: {wheel.name}")
        with zipfile.ZipFile(wheel) as bundle:
            for member in bundle.infolist():
                if member.is_dir():
                    continue
                name = member.filename
                if ".data/" in name:
                    _, section, *rest = name.split("/")
                    if section not in ("purelib", "platlib"):
                        continue
                    name = "/".join(rest)
                target = libraries / name
                if not target.resolve().is_relative_to(libraries.resolve()):
                    raise RuntimeError("Unsafe wheel member")
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(bundle.read(member))
        with wheel.open("rb") as stream:
            MANIFEST.append({"file": wheel.name, "sha256": hashlib.file_digest(stream, "sha256").hexdigest()})
    (RUNTIME / "python314._pth").write_text("python314.zip\n.\nLib/site-packages\napp\nimport site\n")
    app = RUNTIME / "app"
    app.mkdir()
    for name in ("apps", "config"):
        shutil.copytree(ROOT / "backend" / name, app / name,
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
    shutil.copy2(ROOT / "backend/desktop_runtime.py", app / "desktop_runtime.py")
    for path in (RUNTIME / "python.exe", BUILD / "postgresql/pgsql/bin/postgres.exe", BUILD / "vc_redist.x64.exe"):
        with path.open("rb") as stream:
            if stream.read(2) != b"MZ":
                raise RuntimeError(f"Not a Windows executable: {path.name}")
    (BUILD / "windows-inputs.json").write_text(json.dumps(MANIFEST, indent=2) + "\n")
    print(f"Prepared Windows Python, {len(wheels)} dependency wheels, PostgreSQL and VC++ runtime.", flush=True)


if __name__ == "__main__":
    main()
