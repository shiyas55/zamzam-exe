# Zamzam Foods Desktop

A separate desktop project based on the existing Zamzam Foods application. Shops, products, wholesale billing, delivery routes, payments, credit ledgers and staff workflows are retained. The original project is unchanged.

**Business data lives in local PostgreSQL. Cloudinary receives an authenticated JSON backup every 60 minutes.** Cloudinary is backup storage, not the live database.

## Windows installer

On Windows x64, install Node.js 24 and Python 3.12 (including the `py` launcher). Open a terminal in this project and run:

```powershell
npm run dist
```

The build installs locked dependencies, compiles React, runs backend tests, verifies and downloads PostgreSQL and the Microsoft runtime, freezes Python with its dependencies, exercises the frozen backend against a fresh database, then builds:

```text
release/TextileERP-Standard-Setup.exe
```

The requested filename is retained. The installed product and shortcuts are branded **Zamzam Foods**. The customer does not need Node.js, Python, PostgreSQL, or an internet connection to install and use local billing. The build machine needs internet access. Setup requests administrator privileges for the bundled Visual C++ runtime.

Alternatively, place this project in a GitHub repository and manually run `.github/workflows/windows-installer.yml`. The workflow uploads the EXE as a build artifact; it does not publish a release. No remote repository or workflow run has been created by this task.

**Release status:** `release/TextileERP-Standard-Setup.exe` has now been built on this Mac from official prebuilt Windows x64 runtimes. It is an **unsigned installer candidate**. The archive and bundled files are checked, but installation, printing and actual execution still require a clean Windows machine. This is not a verified Windows production release.

The supplied EXE uses embedded Python **3.14.10**, Windows wheels for the pinned backend dependencies, PostgreSQL 17.12 and Electron 45.6.1. Python and PostgreSQL downloads are checked against their published SHA-256 values; Electron downloads use its published checksum verification. Build input hashes are recorded in `build/windows-inputs.json`. The native Windows `npm run dist` path above remains available and uses Python 3.12 plus PyInstaller.

To reproduce the cross build on a Mac with Node.js 24 and Python 3.14 available:

```sh
npm run dist:cross
```

This runs the backend tests on the build host, downloads Windows binaries and dependency wheels, then creates the NSIS EXE without running Windows programs. The Microsoft runtime is downloaded over HTTPS from Microsoft; its publisher signature is checked automatically by the native Windows build path, while the cross build records its SHA-256. Cross building does not run the installer or Windows dependencies.

## First use

1. Install and open Zamzam Foods.
2. Choose a business name, owner username, strong password, and a four-digit settings PIN. Click **Create & open workspace**, then sign in.
3. Add your routes, staff, customer shops and products; use the existing wholesale order entry and invoice printing workflows.
4. Open **Settings → Database & backup**, enter your settings PIN, and configure Cloudinary using your account's cloud name, API key and API secret.
5. Enable hourly uploads and save. The first attempt runs within 30 seconds. Confirm a **SUCCESS** entry in backup history before relying on cloud backup.

There are no seeded accounts or sample business records. Existing database files, credentials and backup exports from the source were not copied. This edition does not add a supplier activation system. The source application's optional WhatsApp integration remains separate; the WhatsApp automation bridge is not bundled. Public customer links and remote driver devices cannot connect to this loopback-only desktop database.

## Backup behavior

- PostgreSQL is the sole live database. The backend runs on a private loopback port with an app-specific request capability. No cloud database URL is accepted by the desktop runtime.
- A consistent JSON snapshot is written to a temporary file, flushed to disk, and atomically renamed before upload. Dates, UUIDs, relationships and monetary values retain Django's lossless representation.
- Cloudinary assets use `resource_type=raw`, `type=authenticated`, and unique paths under `zamzam-backups/<workspace-id>/`. Public upload URLs are never used. Provider-confirmed identity, resource type, access type and byte count are checked before success is recorded. See [Cloudinary access control](https://cloudinary.com/documentation/control_access_to_media).
- Failures retain the local snapshot and retry after five minutes. Schedule timestamps persist across restarts. A missed deadline is attempted after resume. Closing the window keeps the app in the tray; quitting, signing out of Windows, powering off or sleeping pauses backups.
- Enable **Start at Windows sign-in** from the Zamzam tray menu if desired. It is off until enabled by the user.
- The most recent 168 successfully uploaded local copies are retained. Failed copies and manual exports are preserved. Cloud copies are retained without automatic deletion; monitor your Cloudinary storage quota.
- Cloudinary credentials are entered locally. The API secret is encrypted with a key derived from the workspace secret, never returned to the UI, and excluded from snapshots. Device sessions and Telegram credentials are excluded as well. Owner password hashes are included so a restored business can sign in; keep downloaded JSON private.
- **JSON contains database records and file references, not uploaded image/document bytes.** Back up the workspace `media` directory separately if you use document uploads. Large uploads remain subject to your Cloudinary account limits.

No live Cloudinary credentials were supplied, so automated tests simulate provider success/failure. An actual authenticated upload and recovery from your Cloudinary account still need verification after configuration.

## Restore

Use a JSON file generated by this edition, select it in **Settings → Database & backup**, enter the current owner password, and type `RESTORE`. A local safety export is created first. All records are restored in one transaction; invalid schemas, checksums, models or relationships abort the operation. Records are replaced, not merged. Cloudinary configuration remains local. Sign in afterward using credentials stored in the selected backup.

Legacy SQL and older arbitrary JSON imports are intentionally not accepted by this restore screen because the original importer could skip invalid rows. For older backup migration, use a separately validated conversion before replacing business data. Restoring uploaded documents also requires restoring the corresponding `media` directory. The JSON checksum detects accidental corruption; it is not a digital signature proving who made the file.

## Local files and development

The tray menu opens the workspace directory. On Windows the default is under `%APPDATA%\Zamzam Foods\workspace` and contains `database`, `backups`, `media`, `workspace.json`, `desktop.log`, and `postgres.log`. App upgrades and uninstall preserve workspace data. Keep `workspace.json` with a full workspace copy; it contains the local database credentials and encryption key material. Never copy a running PostgreSQL data directory as a backup: quit Zamzam first, or use JSON export.

For local development:

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-desktop.lock
npm ci
npm ci --prefix frontend
npm run build
ZAMZAM_PG_BIN=/path/to/postgresql/bin npm start
```

On Windows use `.venv\Scripts\python.exe`; the prepared PostgreSQL binaries default to `build/postgresql/pgsql/bin`. `ZAMZAM_DATA_DIR` can point at an isolated development workspace. `ZAMZAM_PYTHON` can override the development Python executable. The normal installed app uses its own bundled backend.

## Verification

```sh
npm test
npm run check
.venv/bin/python scripts/smoke_runtime.py --pg-bin /path/to/postgresql/bin
ZAMZAM_PG_BIN=/path/to/postgresql/bin node scripts/smoke_desktop.cjs
```

The backend suite includes billing/ledger integrity, permissions, setup, hourly deadlines, upload failure/retry, secret protection, concurrent backup prevention, and transactional restore. The runtime smoke test uses a new temporary PostgreSQL cluster and verifies restart persistence. Desktop smoke testing uses a temporary workspace and produces screenshots in `review/`.

Validated on this Mac: **166 backend tests passed**; **32 focused regression tests passed** after final setup/security edits; TypeScript/Vite build passed; source and frozen Python runtime smoke tests passed against local PostgreSQL; Electron onboarding, login, PIN, backup screen and JSON download passed with no uncaught renderer errors. The frozen executable tested here is a macOS validation artifact under `build/`, not the Windows installer. Review images: [workspace setup](review/workspace-setup.png) and [database backup](review/database-backup.png).

Before distributing the EXE, test clean installation, upgrade preserving data, uninstall/reinstall, tray behavior, sleep/resume, real Cloudinary upload/recovery, and printing with the intended Windows printer. Bundled downloads are from [EDB](https://www.enterprisedb.com/download-postgresql-binaries) (pinned SHA-256) and [Microsoft](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) (publisher signature verified by the native Windows build).
# zamzam-exe
