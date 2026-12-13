# -*- coding: utf-8 -*-
"""
Exceptions raised during single sign-on. Their string representation
is a translated, user facing message which is displayed on the login page.
"""

from django.utils.translation import gettext_lazy as _
from social_core.exceptions import AuthException


class SSOError(AuthException):
    """Base class for all Kiwi TCMS specific SSO errors"""

    message = ""

    def __str__(self):
        return str(self.message)


class SSOMisconfigured(SSOError):
    message = _(
        "Single sign-on is not configured correctly. Please contact an administrator."
    )


class SSOProviderUnavailable(SSOError):
    message = _("Unable to connect to the login service. Please try again later.")


class SSOAmbiguousEmail(SSOError):
    message = _(
        "More than one account uses this email address. "
        "Please contact an administrator."
    )


class SSOAccountNotProvisioned(SSOError):
    message = _(
        "You don't have a Kiwi TCMS account yet. Please contact an administrator."
    )


class SSOAccountPendingApproval(SSOError):
    message = _(
        "Your account has been created, but you need an administrator to activate it"
    )


class SSOAccountInactive(SSOError):
    message = _("Your account is disabled. Please contact an administrator.")
