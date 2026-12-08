import hmac

from django.conf import settings
from django.http import JsonResponse
from .backups import data_gate


class DesktopBoundaryMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # The main process injects this capability into its own loopback requests.
        # Random websites and other local clients cannot claim first-run setup.
        expected = settings.DESKTOP_SESSION_TOKEN
        if not expected or not hmac.compare_digest(request.headers.get("X-Zamzam-Desktop", ""), expected):
            return JsonResponse({"detail": "Open this workspace from the Zamzam desktop app."}, status=403)
        if request.path.startswith("/api/v1/desktop/backups/"):
            return self.get_response(request)
        with data_gate:
            return self.get_response(request)
