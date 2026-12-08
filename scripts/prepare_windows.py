"""Download and verify redistributables only at build time, never on customer PCs."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
PG_URL = "https://get.enterprisedb.com/postgresql/postgresql-17.12-3-windows-x64-binaries.zip"
PG_SHA256 = "6ae2465747d38647b156ad2465b16a3e463e88e4b22bd8e154333144c7b04ef4"


def download(url, path):
    partial = path.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=120) as source, partial.open("wb") as target:
        shutil.copyfileobj(source, target)
    partial.replace(path)


def main():
    BUILD.mkdir(exist_ok=True)
    archive = BUILD / "postgresql.zip"
    if not archive.exists() or hashlib.file_digest(archive.open("rb"), "sha256").hexdigest() != PG_SHA256:
        download(PG_URL, archive)
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != PG_SHA256:
            raise RuntimeError("PostgreSQL archive checksum does not match EDB's published checksum.")
    with zipfile.ZipFile(archive) as bundle:
        target = BUILD / "postgresql"
        for member in bundle.infolist():
            if not (target / member.filename).resolve().is_relative_to(target.resolve()):
                raise RuntimeError("Unsafe PostgreSQL archive path")
        bundle.extractall(target)
    runtime = BUILD / "vc_redist.x64.exe"
    download("https://aka.ms/vc14/vc_redist.x64.exe", runtime)
    # Microsoft updates this URL. Verify its Authenticode publisher rather than
    # silently trusting a moving binary or pinning an obsolete runtime.
    clean_env = {key: value for key, value in os.environ.items() if key.upper() != "PSMODULEPATH"}
    powershell = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    ps_exe = str(powershell) if powershell.exists() else "powershell"
    subprocess.run([ps_exe, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                    "-File", str(ROOT / "desktop/verify_runtime.ps1"), "-RuntimePath", str(runtime)],
                   env=clean_env, check=True)
    print("Verified PostgreSQL archive and Microsoft Visual C++ publisher.")


if __name__ == "__main__":
    main()
