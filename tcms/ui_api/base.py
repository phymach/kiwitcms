import json

from django.core.exceptions import PermissionDenied
from django.http import Http404, JsonResponse
from django.utils.translation import gettext as _
from django.views.generic.base import View

# the largest PK which every supported database is able to handle
MAX_PK = 2**31 - 1


def to_pk(value):
    """
    Returns a value which is always safe to use in a query. -1 never matches.
    """
    try:
        value = int(value)
    except (TypeError, ValueError, OverflowError):
        return -1
    return value if 0 < value <= MAX_PK else -1


def options(queryset, label="name"):
    result = []
    for pk, name in queryset.values_list("pk", label):
        result.append({"id": pk, "name": name})
    return result


def has_permission(user, perm, obj=None):
    """
    Same rules as ``object_permission_required(accept_global_perms=True)``:
    either the global permission or the one for this object is enough.
    """
    if user.has_perm(perm):
        return True
    return obj is not None and user.has_perm(perm, obj)


def require_permission(user, perm, obj=None):
    if not has_permission(user, perm, obj):
        raise PermissionDenied


class JsonView(View):
    """
    Base class for everything under ``/ui-api/``.

    Responds with status codes instead of redirects because the caller is
    JavaScript. Strings are returned as they are, without HTML escaping!
    """

    # global permission, checked before the request is handled.
    # Views dealing with object permissions call require_permission() instead
    permission = None

    def dispatch(self, request, *args, **kwargs):
        response = self._dispatch(request, *args, **kwargs)
        response.headers["Cache-Control"] = "no-store"
        return response

    def _dispatch(self, request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse({"error": _("Login required")}, status=401)

        try:
            if self.permission:
                require_permission(request.user, self.permission)
            return super().dispatch(request, *args, **kwargs)
        except PermissionDenied:
            return JsonResponse({"error": _("Permission denied")}, status=403)
        except Http404:
            return JsonResponse({"error": _("Not found")}, status=404)

    @staticmethod
    def form_errors(errors):
        return JsonResponse({"errors": errors}, status=400)

    @staticmethod
    def json_body(request):
        """
        Returns the request body as a dict or None when it is malformed.
        """
        try:
            data = json.loads(request.body)
        except ValueError:
            return None
        return data if isinstance(data, dict) else None
