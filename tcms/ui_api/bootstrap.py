from django.conf import settings
from django.contrib.messages import get_messages
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.urls import reverse
from django.utils import timezone
from django.utils.translation import get_language

from tcms.ui_api.base import JsonView
from tcms.ui_api.menu import forbidden_links, serialize_menu


def to_local_iso(value):
    """
    Wall clock time, without UTC offset, in the time zone of the server.
    """
    if timezone.is_aware(value):
        value = timezone.localtime(value)
    return value.replace(tzinfo=None, microsecond=0).isoformat()


class BootstrapView(JsonView):
    http_method_names = ["get"]

    @staticmethod
    def get(request):
        user = request.user

        help_menu = []
        for url, label in settings.HELP_MENU_ITEMS:
            help_menu.append({"label": str(label), "url": str(url)})

        # note: iterating over the messages marks them as displayed
        messages = []
        for message in get_messages(request):
            messages.append({"level": message.level_tag, "html": str(message)})

        return JsonResponse(
            {
                "user": {
                    "id": user.pk,
                    "username": user.username,
                    "hasUsablePassword": user.has_usable_password(),
                },
                "permissions": sorted(user.get_all_permissions()),
                "csrfToken": get_token(request),
                "language": get_language(),
                "version": settings.KIWI_VERSION,
                "defaultPageSize": settings.DEFAULT_PAGE_SIZE,
                "serverTime": to_local_iso(timezone.now()),
                "timeZone": timezone.get_current_timezone_name(),
                "menu": serialize_menu(settings.MENU_ITEMS, forbidden_links(user)),
                "helpMenu": help_menu,
                "urls": {
                    "logout": reverse("tcms-logout"),
                    "profile": reverse("tcms-profile", args=[user.pk]),
                    "passwordChange": reverse("admin:password_change"),
                    "resetEmail": reverse("reset-user-email", args=[user.pk]),
                    "translationMode": reverse("translation-mode"),
                },
                "messages": messages,
            }
        )
