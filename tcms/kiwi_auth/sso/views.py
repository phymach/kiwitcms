# -*- coding: utf-8 -*-
from django.http import Http404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt, csrf_protect
from django.views.generic.base import View
from social_django import views as social_views

from tcms.kiwi_auth.sso.utils import sso_enabled

# CSRF is still enforced for begin, but only after the SSO_ENABLED check
# so that a disabled feature always answers 404 (see AC-1, AC-4a)
_protected_auth = csrf_protect(social_views.auth)


@method_decorator(csrf_exempt, name="dispatch")
class SSOBegin(View):  # pylint: disable=missing-permission-required
    """
    Start single sign-on. Order of checks:
    SSO disabled -> 404; then CSRF (POST without valid token -> 403);
    then ``social_django.views.auth`` which only accepts POST (GET -> 405).
    The ``next`` field is read from POST data as well.
    """

    def dispatch(self, request, *args, **kwargs):
        if not sso_enabled():
            raise Http404()
        return _protected_auth(request, kwargs["backend"])


@method_decorator(csrf_exempt, name="dispatch")
class SSOComplete(View):  # pylint: disable=missing-permission-required
    """
    Callback from the identity provider, protected by the OIDC
    ``state`` & ``nonce`` parameters instead of a CSRF token.
    """

    def dispatch(self, request, *args, **kwargs):
        if not sso_enabled():
            raise Http404()
        return social_views.complete(request, kwargs["backend"])
