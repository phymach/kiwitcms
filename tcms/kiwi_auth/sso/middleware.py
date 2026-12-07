# -*- coding: utf-8 -*-
import logging
from http import HTTPStatus

from django.utils.translation import gettext
from social_core.exceptions import SocialAuthBaseException
from social_django.middleware import SocialAuthExceptionMiddleware

from tcms.kiwi_auth.sso.exceptions import SSOError, SSOMisconfigured

logger = logging.getLogger("tcms.kiwi_auth.sso")


class SSOExceptionMiddleware(SocialAuthExceptionMiddleware):
    """
    Turn single sign-on failures into an error message on the login page
    instead of HTTP 500. Never logs tokens, secrets or provider responses.
    """

    def process_exception(self, request, exception):
        if not isinstance(exception, SocialAuthBaseException):
            return None

        if getattr(request, "social_strategy", None) is not None:
            level = (
                logging.ERROR
                if isinstance(exception, SSOMisconfigured)
                else logging.WARNING
            )
            session = getattr(request, "session", None)
            logger.log(
                level,
                "SSO login failed: %s code=%s stage=%s sub=%s",
                type(exception).__name__,
                getattr(exception, "code", ""),
                getattr(exception, "stage", ""),
                session.get("sso_pending_sub") if session is not None else None,
            )

        return super().process_exception(request, exception)

    def raise_exception(self, request, exception):
        # always convert to a message, even when DEBUG=True
        return False

    def get_error_status(self, request, exception):
        # NOTE: the status is only used by the parent class to decide if a
        # traceback is logged; users are always redirected to the login page.
        # Expected failures (incl. IdP unreachable) are logged as WARNING above.
        if isinstance(exception, SSOMisconfigured):
            return HTTPStatus.INTERNAL_SERVER_ERROR
        if isinstance(exception, SSOError):
            return HTTPStatus.FORBIDDEN
        return super().get_error_status(request, exception)

    def get_message(self, request, exception):
        if isinstance(exception, SSOError):
            return str(exception)
        return gettext("Login with single sign-on failed. Please try again.")
