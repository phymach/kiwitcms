# -*- coding: utf-8 -*-
from social_core.backends.open_id_connect import OpenIdConnectAuth
from social_core.exceptions import AuthProviderError

from tcms.kiwi_auth.sso.exceptions import SSOMisconfigured, SSOProviderUnavailable

# AuthProviderError codes which mean we couldn't talk to the identity provider
UNAVAILABLE_CODES = ("timeout", "connection_failed", "tls_error")


class KeycloakOIDC(OpenIdConnectAuth):
    """
    Generic OpenID Connect backend configured via OIDC discovery,
    see ``SOCIAL_AUTH_OIDC_*`` settings.
    """

    name = "oidc"

    def auth_url(self):
        if not all(
            (
                self.setting("OIDC_ENDPOINT"),
                self.setting("KEY"),
                self.setting("SECRET"),
            )
        ):
            raise SSOMisconfigured(self, code="invalid_setting", stage="begin")
        return super().auth_url()

    def request(self, url, *args, **kwargs):
        try:
            return super().request(url, *args, **kwargs)
        except AuthProviderError as err:
            if err.code in UNAVAILABLE_CODES:
                raise SSOProviderUnavailable(
                    self, code=err.code, stage=err.stage
                ) from err
            raise
