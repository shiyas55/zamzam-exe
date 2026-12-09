from django.urls import path
from .views import (WorkspaceView, CloudSettingsView, UploadBackupView,
                    LocalBackupNowView, DownloadBackupFileView,
                    ExportBackupView, RestoreBackupView, DisabledLegacyView)

urlpatterns = [
    path("desktop/workspace/", WorkspaceView.as_view()),
    path("desktop/backups/settings/", CloudSettingsView.as_view()),
    path("desktop/backups/local/", LocalBackupNowView.as_view()),
    path("desktop/backups/files/<str:filename>/", DownloadBackupFileView.as_view()),
    path("desktop/backups/upload/", UploadBackupView.as_view()),
    path("desktop/backups/export/", ExportBackupView.as_view()),
    path("desktop/backups/restore/", RestoreBackupView.as_view()),
    # Retire the old SQL importer/merge restore and arbitrary service launcher.
    path("database/restore/", DisabledLegacyView.as_view()),
    path("database/backup/", DisabledLegacyView.as_view()),
    path("services/manage/", DisabledLegacyView.as_view()),
    path("database/clear-all/", DisabledLegacyView.as_view()),
    path("database/clear-date/", DisabledLegacyView.as_view()),
]
