# Zamzam local backend

The installed application enters through `desktop_runtime.py`. It owns a private PostgreSQL cluster, applies migrations, serves Django through Waitress, and starts the hourly JSON backup worker.

`config.settings.desktop` is the production desktop configuration. It reads workspace credentials and rejects remote database configuration. Business services are in `apps/`; desktop setup, backup, restore and request isolation are in `apps/desktop/`.

Use `requirements-desktop.lock` for this edition and `config.settings.test` for isolated tests. The source's development/production deployment files are retained for reference and are not the desktop entry point. See the [project guide](../README.md).
