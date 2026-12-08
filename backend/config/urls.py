"""
Zamzam Foods Main URL Configuration.
API versioning: /api/v1/
Modular routing with OpenAPI 3.0 schema and Swagger/Redoc documentation.
"""

from django.contrib import admin
from django.urls import path, include
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from apps.common.views import health_check

# Customize Admin Site Branding
admin.site.site_header = "Zamzam Foods Administration"
admin.site.site_title = "Zamzam Foods Portal"
admin.site.index_title = "Operations & Financial Management"

from django.conf import settings
from django.conf.urls.static import static

api_v1_patterns = [
    path("auth/", include("apps.accounts.urls")),
    path("", include("apps.accounts.urls")),
    path("", include("apps.routes.urls")),
    path("", include("apps.customers.urls")),
    path("", include("apps.products.urls")),
    path("", include("apps.orders.urls")),
    path("", include("apps.deliveries.urls")),
    path("", include("apps.payments.urls")),
    path("", include("apps.credits.urls")),
    path("", include("apps.common.urls")),
    path("reports/", include("apps.reports.urls")),
    path("whatsapp/", include("apps.whatsapp.urls")),

    # API Documentation
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="api_v1:schema"), name="swagger-ui"),
    path("redoc/", SpectacularRedocView.as_view(url_name="api_v1:schema"), name="redoc"),
]

if "apps.desktop.apps.DesktopConfig" in settings.INSTALLED_APPS:
    api_v1_patterns.insert(0, path("", include("apps.desktop.urls")))

urlpatterns = [
    path("admin/", admin.site.urls),
    # Public health check — used by Koyeb to verify container liveness
    path("api/health/", health_check, name="health_check"),
    # Direct Meta Webhook endpoint (/api/whatsapp/webhook/)
    path("api/whatsapp/", include("apps.whatsapp.urls")),
    path("api/v1/", include((api_v1_patterns, "api_v1"))),
]

if "apps.desktop.apps.DesktopConfig" in settings.INSTALLED_APPS:
    from apps.desktop.views import LocalMediaView
    urlpatterns.append(path("media/<path:path>", LocalMediaView.as_view()))

from django.views.static import serve
from django.urls import re_path

from pathlib import Path
from django.http import FileResponse, HttpResponse

def serve_spa(request, path=""):
    import os
    dist_dir = Path(os.environ.get("ZAMZAM_FRONTEND_DIR", Path(settings.BASE_DIR).parent / "frontend" / "dist"))
    if not dist_dir.exists():
        dist_dir = Path(settings.BASE_DIR) / "dist"
    
    if path:
        target_file = (dist_dir / path).resolve()
        if target_file.is_relative_to(dist_dir.resolve()) and target_file.is_file():
            response = FileResponse(open(target_file, "rb"))
            if path in ["sw.js", "version.json", "manifest.json"] or path.endswith(".html"):
                response["Cache-Control"] = "no-cache, no-store, must-revalidate"
                response["Pragma"] = "no-cache"
                response["Expires"] = "0"
            elif "assets/" in path:
                response["Cache-Control"] = "public, max-age=31536000, immutable"
            return response

    index_file = dist_dir / "index.html"
    if index_file.exists():
        response = FileResponse(open(index_file, "rb"))
        response["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response["Pragma"] = "no-cache"
        response["Expires"] = "0"
        return response

    return HttpResponse("<h1>Zamzam Foods API</h1><p>Visit <a href='/api/v1/'>/api/v1/</a></p>")

# Serve frontend single-page application for all non-API paths
urlpatterns += [
    re_path(r"^(?P<path>.*)$", serve_spa),
]

