"""Production desktop settings: loopback only, explicit local PostgreSQL, no cloud DB."""
import json
import os
from pathlib import Path
from .base import *

DEBUG = False
DESKTOP_DATA_DIR = Path(os.environ["ZAMZAM_DATA_DIR"]).resolve()
_workspace = json.loads((DESKTOP_DATA_DIR / "workspace.json").read_text())
SECRET_KEY = _workspace["django_secret"]
SIMPLE_JWT = {**SIMPLE_JWT, "SIGNING_KEY": SECRET_KEY}
DESKTOP_WORKSPACE_ID = _workspace["id"]
DESKTOP_SESSION_TOKEN = os.environ["ZAMZAM_SESSION_TOKEN"]
ALLOWED_HOSTS = ["127.0.0.1"]
INSTALLED_APPS += ["apps.desktop.apps.DesktopConfig"]
MIDDLEWARE.insert(0, "apps.desktop.middleware.DesktopBoundaryMiddleware")
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = []
CSRF_TRUSTED_ORIGINS = []
JWT_COOKIE_SECURE = False  # HTTP is bound strictly to loopback, guarded by a capability.
JWT_COOKIE_SAMESITE = "Strict"
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "NAME": "zamzam", "USER": "zamzam", "PASSWORD": _workspace["db_password"],
    "HOST": "127.0.0.1", "PORT": os.environ["ZAMZAM_PG_PORT"], "CONN_MAX_AGE": 0,
    "OPTIONS": {"connect_timeout": 10},
}}
MEDIA_ROOT = DESKTOP_DATA_DIR / "media"
STATIC_ROOT = DESKTOP_DATA_DIR / "static"
DEFAULT_FILE_STORAGE = "django.core.files.storage.FileSystemStorage"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}
IS_VALID_CLOUDINARY = False
CLOUDINARY_URL = ""
CLOUDINARY_STORAGE = {}
DATA_UPLOAD_MAX_MEMORY_SIZE = 128 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": {"login": "10/min"}}
