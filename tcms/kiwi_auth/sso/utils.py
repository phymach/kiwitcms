# -*- coding: utf-8 -*-
"""
Helpers for single sign-on. All switches are evaluated at request time
so that they can be changed via settings without touching URL configuration.
"""

import functools
import logging
from urllib.parse import urlencode

from django.conf import settings
from django.http import Http404
from django.urls import reverse

logger = logging.getLogger("tcms.kiwi_auth.sso")


def sso_enabled():
    return bool(getattr(settings, "SSO_ENABLED", False))


def local_login_enabled():
    return not sso_enabled() or bool(getattr(settings, "SSO_LOCAL_LOGIN_ENABLED", True))


def normalize_group(name):
    return name.strip().lstrip("/")


def require_local_login(view):
    """
    Decorator for views which only make sense when local
    username/password login is allowed, e.g. password reset.
    """

    @functools.wraps(view)
    def wrapper(request, *args, **kwargs):  # pylint: disable=nested-function-found
        if not local_login_enabled():
            raise Http404()
        return view(request, *args, **kwargs)

    return wrapper


def build_idp_logout_url(request, id_token):
    """
    Return the RP-Initiated logout URL of the identity provider
    or None if it can't be determined.
    """
    # pylint: disable=import-outside-toplevel
    from social_django.utils import load_strategy

    from tcms.kiwi_auth.sso.backends import KeycloakOIDC

    try:
        backend = KeycloakOIDC(load_strategy(request), redirect_uri=None)
        end_session = backend.oidc_config().get("end_session_endpoint")
    except Exception as err:  # pylint: disable=broad-exception-caught
        logger.warning(
            "SSO logout: unable to discover end_session_endpoint: %s",
            type(err).__name__,
        )
        return None

    if not end_session:
        logger.warning("SSO logout: end_session_endpoint is empty")
        return None

    query = urlencode(
        {
            "id_token_hint": id_token,
            "client_id": settings.SOCIAL_AUTH_OIDC_KEY,
            "post_logout_redirect_uri": request.build_absolute_uri(
                reverse("tcms-login")
            ),
        }
    )
    separator = "&" if "?" in end_session else "?"
    return f"{end_session}{separator}{query}"
