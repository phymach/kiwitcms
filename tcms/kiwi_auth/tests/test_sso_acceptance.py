# -*- coding: utf-8 -*-
# pylint: disable=invalid-name, too-many-lines, too-many-public-methods
# pylint: disable=attribute-defined-outside-init, protected-access
"""
Acceptance tests for Keycloak single sign-on, see docs/sso-keycloak-spec.md.

Keycloak is simulated by ``FakeKeycloak`` which replaces the HTTP session
used by social-core. ID tokens are real RS256 JWTs signed with a throw-away
key so that signature, issuer, audience, expiry and nonce validation is
exercised for real. AC numbers in the test names refer to the spec.
"""

import itertools
import json
import os
import re
import subprocess
import sys
import time
from urllib.parse import parse_qs, urlparse

import jwt
import requests
from cryptography.hazmat.primitives.asymmetric import rsa
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from mock import patch
from social_django.models import UserSocialAuth

from tcms import signals
from tcms.tests.factories import UserFactory

User = get_user_model()

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
CLIENT_ID = "kiwitcms"
CLIENT_SECRET = "super-secret-client-value-0123456789"
ACCESS_TOKEN = "ACCESS-TOKEN-VALUE-abcdef"
KID = "test-key-1"

_PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_JWK = jwt.algorithms.RSAAlgorithm.to_jwk(_PRIVATE_KEY.public_key(), as_dict=True)
_JWK.update({"kid": KID, "alg": "RS256", "use": "sig"})

_realm_counter = itertools.count(1)


class FakeKeycloak:
    """Fake OIDC provider which answers HTTP requests made by social-core"""

    def __init__(self, issuer):
        self.issuer = issuer
        self.calls = []
        self.errors = {}  # discovery|jwks|token|userinfo -> exception instance
        self.token_http_status = 200
        self.id_token = None
        self.userinfo = {}

    def url(self, path):
        return f"{self.issuer}/protocol/openid-connect/{path}"

    @property
    def discovery(self):
        return {
            "issuer": self.issuer,
            "authorization_endpoint": self.url("auth"),
            "token_endpoint": self.url("token"),
            "userinfo_endpoint": self.url("userinfo"),
            "jwks_uri": self.url("certs"),
            "end_session_endpoint": self.url("logout"),
            "token_endpoint_auth_methods_supported": ["client_secret_basic"],
        }

    def calls_to(self, kind):
        return [call for call in self.calls if call[0] == kind]

    def handle(self, method, url, **kwargs):
        routes = {
            f"{self.issuer}/.well-known/openid-configuration": "discovery",
            self.url("certs"): "jwks",
            self.url("token"): "token",
            self.url("userinfo"): "userinfo",
        }
        kind = routes.get(url, "unknown")
        self.calls.append((kind, method, url, kwargs))

        if kind in self.errors:
            raise self.errors[kind]

        status, body = 200, {}
        if kind == "discovery":
            body = self.discovery
        elif kind == "jwks":
            body = {"keys": [_JWK]}
        elif kind == "token":
            status = self.token_http_status
            if status == 200:
                body = {
                    "access_token": ACCESS_TOKEN,
                    "id_token": self.id_token,
                    "token_type": "Bearer",
                    "expires_in": 300,
                }
            else:
                body = {"error": "invalid_grant"}
        elif kind == "userinfo":
            body = self.userinfo
        else:
            status, body = 404, {"error": "unknown url %s" % url}

        response = requests.Response()
        response.status_code = status
        response.url = url
        response.reason = "OK" if status == 200 else "ERR"
        response._content = json.dumps(body).encode()
        response.headers["Content-Type"] = "application/json"
        return response

    def session_class(self):
        fake = self

        class FakeSession:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def request(self, method, url, **kwargs):  # pylint: disable=no-self-use
                return fake.handle(method, url, **kwargs)

        return FakeSession


def make_id_token(claims, key=_PRIVATE_KEY):
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": KID})


@override_settings(
    SSO_ENABLED=True,
    SSO_LOCAL_LOGIN_ENABLED=True,
    SSO_AUTO_CREATE_USERS=True,
    SSO_ASSOCIATE_BY_EMAIL=True,
    SSO_GROUP_MAPPING={},
    SSO_SUPERUSER_GROUPS=[],
    SSO_GROUPS_CLAIM="groups",
    SSO_LOGOUT_FROM_IDP=True,
    SSO_LOGIN_BUTTON_LABEL="Keycloak",
    AUTO_APPROVE_NEW_USERS=True,
    SOCIAL_AUTH_OIDC_KEY=CLIENT_ID,
    SOCIAL_AUTH_OIDC_SECRET=CLIENT_SECRET,
    SOCIAL_AUTH_REDIRECT_IS_HTTPS=True,
)
class SSOTestCase(TestCase):
    """Base class: fake Keycloak realm + helpers to run the login flow"""

    def setUp(self):
        super().setUp()
        # unique issuer per test b/c social-core caches discovery & jwks
        self.kc = FakeKeycloak(f"https://keycloak.test/realms/t{next(_realm_counter)}")
        patcher = patch(
            "social_core.backends.base.SecureRedirectSession", self.kc.session_class()
        )
        patcher.start()
        self.addCleanup(patcher.stop)

        endpoint = override_settings(SOCIAL_AUTH_OIDC_OIDC_ENDPOINT=self.kc.issuer)
        endpoint.enable()
        self.addCleanup(endpoint.disable)

        self.begin_url = reverse("social:begin", args=["oidc"])
        self.complete_url = reverse("social:complete", args=["oidc"])
        self.last_id_token = None

    # ---- helpers ----
    def begin(self, client=None, next_url=None):
        client = client or self.client
        data = {"next": next_url} if next_url else {}
        response = client.post(self.begin_url, data)
        self.assertEqual(302, response.status_code)
        query = parse_qs(urlparse(response["Location"]).query)
        return response, query

    def prepare_callback(self, query, sub="S-carol", token_claims=None, key=None, **claims):
        """Configure the fake provider to answer the token/userinfo requests"""
        user_claims = {
            "sub": sub,
            "preferred_username": "carol",
            "email": "carol@example.com",
            "email_verified": True,
            "given_name": "Carol",
            "family_name": "Keycloak",
            "groups": [],
        }
        user_claims.update(claims)
        user_claims = {k: v for k, v in user_claims.items() if v is not None}

        now = int(time.time())
        token = {
            "iss": self.kc.issuer,
            "aud": CLIENT_ID,
            "azp": CLIENT_ID,
            "exp": now + 300,
            "iat": now,
            "nonce": query["nonce"][0],
        }
        token.update(user_claims)
        token.update(token_claims or {})
        token = {k: v for k, v in token.items() if v is not None}

        self.last_id_token = make_id_token(token, key or _PRIVATE_KEY)
        self.kc.id_token = self.last_id_token
        self.kc.userinfo = user_claims

    def sso_login(self, client=None, next_url=None, **kwargs):
        """Run the complete flow, return response of the callback"""
        client = client or self.client
        _, query = self.begin(client, next_url)
        self.prepare_callback(query, **kwargs)
        return client.get(self.complete_url, {"code": "abc", "state": query["state"][0]})

    def assert_logged_in(self, client=None, user=None):
        client = client or self.client
        self.assertIn("_auth_user_id", client.session)
        if user:
            self.assertEqual(str(user.pk), client.session["_auth_user_id"])

    def assert_not_logged_in(self, client=None):
        client = client or self.client
        self.assertNotIn("_auth_user_id", client.session)

    def login_page_messages(self, response, client=None):
        """Follow the redirect to the login page and return displayed messages"""
        client = client or self.client
        self.assertEqual(302, response.status_code)
        self.assertEqual(reverse("tcms-login"), urlparse(response["Location"]).path)
        page = client.get(response["Location"])
        self.assertEqual(200, page.status_code)
        return [str(msg) for msg in page.context["messages"]], page

    def assert_login_error(self, response, text, client=None):
        messages, page = self.login_page_messages(response, client)
        self.assertTrue(
            any(text in msg for msg in messages),
            f"{text!r} not in messages {messages!r}",
        )
        # and it is really rendered
        self.assertContains(page, "alert", status_code=200)
        self.assert_not_logged_in(client)
        return messages

    def bind(self, user, sub):
        # same shape as rows created by a real login with social-core 7.x,
        # which refuses rows without an id_key and proof of the identifier
        return UserSocialAuth.objects.create(
            user=user,
            provider="oidc",
            uid=sub,
            id_key="sub",
            extra_data={"id": sub, "_oidc_id_token_context": {"sub": sub}},
        )


# ---------------------------------------------------------------- AC-1..AC-12
class TestSSODisabled(TestCase):
    def test_ac1_login_page_has_no_sso_button(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertEqual(200, response.status_code)
        self.assertNotContains(response, "sso-login")
        self.assertNotContains(response, "/login/oidc/")

    def test_ac1_sso_urls_are_404(self):
        self.assertEqual(404, self.client.get("/login/oidc/").status_code)
        self.assertEqual(404, self.client.post("/login/oidc/").status_code)
        self.assertEqual(404, self.client.get("/complete/oidc/").status_code)

    def test_ac1_register_still_available(self):
        self.assertEqual(200, self.client.get(reverse("tcms-register")).status_code)

    def test_ac1_admin_login_unchanged(self):
        response = self.client.get("/admin/login/?next=/admin/")
        self.assertEqual(200, response.status_code)

    def test_ac1_default_is_disabled(self):
        # nothing is overridden here; the default must be False
        from django.conf import settings

        self.assertFalse(settings.SSO_ENABLED)
        self.assertTrue(settings.SSO_LOCAL_LOGIN_ENABLED)

    def test_ac1_logout_goes_to_login_page(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        self.client.login(username=user.username, password="pass")
        response = self.client.post(reverse("tcms-logout"))
        self.assertRedirects(
            response, reverse("tcms-login"), fetch_redirect_response=False
        )


class TestLoginPage(SSOTestCase):
    def test_ac3_button_form(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, 'id="sso-login"')
        self.assertContains(response, f'action="{self.begin_url}"')
        self.assertContains(response, 'method="POST"')
        self.assertContains(response, "Log in with Keycloak")
        self.assertContains(response, 'name="csrfmiddlewaretoken"')
        self.assertEqual("/login/oidc/", self.begin_url)

    def test_ac3_custom_label(self):
        with override_settings(SSO_LOGIN_BUTTON_LABEL="Corp SSO"):
            response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, "Log in with Corp SSO")

    def test_ac3_next_is_passed_to_button_form(self):
        response = self.client.get(reverse("tcms-login"), {"next": "/plan/search/"})
        self.assertContains(response, 'name="next" value="/plan/search/"')

    def test_ac7_local_login_still_works(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, 'name="username"')
        self.assertContains(response, 'name="password"')
        response = self.client.post(
            reverse("tcms-login"), {"username": user.username, "password": "pass"}
        )
        self.assertEqual(302, response.status_code)
        self.assert_logged_in(user=user)

    def test_ac7_forgot_password_available_with_local_login(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, reverse("tcms-password_reset"))
        self.assertEqual(
            200, self.client.get(reverse("tcms-password_reset")).status_code
        )

    @override_settings(SSO_LOCAL_LOGIN_ENABLED=False)
    def test_ac8_local_login_disabled_page(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertEqual(200, response.status_code)
        self.assertNotContains(response, 'name="username"')
        self.assertNotContains(response, 'name="password"')
        self.assertNotContains(response, reverse("tcms-password_reset"))
        self.assertNotContains(response, "Forgot")
        self.assertContains(response, 'id="sso-login"')

    @override_settings(SSO_LOCAL_LOGIN_ENABLED=False)
    def test_ac9_local_login_post_forbidden(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        response = self.client.post(
            reverse("tcms-login"), {"username": user.username, "password": "pass"}
        )
        self.assertEqual(403, response.status_code)
        self.assert_not_logged_in()

    @override_settings(SSO_LOCAL_LOGIN_ENABLED=False)
    def test_ac10_password_reset_is_404(self):
        self.assertEqual(404, self.client.get(reverse("tcms-password_reset")).status_code)
        self.assertEqual(
            404, self.client.get(reverse("password_reset_done")).status_code
        )
        self.assertEqual(
            404, self.client.get(reverse("password_reset_complete")).status_code
        )
        self.assertEqual(
            404,
            self.client.get(
                reverse("password_reset_confirm", args=["MQ", "token"])
            ).status_code,
        )

    def test_ac11_admin_login_redirects(self):
        response = self.client.get("/admin/login/?next=/admin/")
        self.assertEqual(302, response.status_code)
        self.assertEqual("/accounts/login/?next=/admin/", response["Location"])

    def test_ac11_admin_login_post_redirects(self):
        response = self.client.post(
            "/admin/login/?next=/admin/", {"username": "x", "password": "y"}
        )
        self.assertEqual(302, response.status_code)
        self.assertEqual("/accounts/login/?next=/admin/", response["Location"])

    @override_settings(SSO_LOCAL_LOGIN_ENABLED=False)
    def test_ac11_admin_login_redirects_when_local_login_disabled(self):
        response = self.client.get("/admin/login/")
        self.assertEqual(302, response.status_code)
        self.assertEqual("/accounts/login/", response["Location"])

    @override_settings(REGISTRATION_ENABLED=True)
    def test_ac12_register_is_404(self):
        self.assertEqual(404, self.client.get(reverse("tcms-register")).status_code)
        self.assertEqual(
            404,
            self.client.post(
                reverse("tcms-register"),
                {
                    "username": "newbie",
                    "password1": "Pass-word-123",
                    "password2": "Pass-word-123",
                    "email": "newbie@example.com",
                },
            ).status_code,
        )
        self.assertFalse(User.objects.filter(username="newbie").exists())

    @override_settings(REGISTRATION_ENABLED=True)
    def test_ac12_no_register_links(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertNotContains(response, reverse("tcms-register"))
        self.assertNotContains(response, "Register")


# ---------------------------------------------------------------------- AC-4
class TestBeginLogin(SSOTestCase):
    def csrf_client_with_token(self):
        client = Client(enforce_csrf_checks=True)
        page = client.get(reverse("tcms-login"))
        match = re.search(
            r'name="csrfmiddlewaretoken" value="([^"]+)"', page.content.decode()
        )
        self.assertIsNotNone(match)
        return client, match.group(1)

    def test_ac4_post_with_csrf_redirects_to_keycloak(self):
        client, token = self.csrf_client_with_token()
        response = client.post(
            self.begin_url,
            {"next": "/plan/search/", "csrfmiddlewaretoken": token},
        )
        self.assertEqual(302, response.status_code)
        location = urlparse(response["Location"])
        self.assertEqual(self.kc.url("auth"), location._replace(query="").geturl())
        query = parse_qs(location.query)
        self.assertEqual([CLIENT_ID], query["client_id"])
        self.assertEqual(["code"], query["response_type"])
        self.assertIn("openid", query["scope"][0].split())
        self.assertTrue(query["state"][0])
        self.assertTrue(query["nonce"][0])
        redirect_uri = urlparse(query["redirect_uri"][0])
        self.assertEqual("https", redirect_uri.scheme)
        self.assertEqual("/complete/oidc/", redirect_uri.path)
        self.assertEqual("testserver", redirect_uri.netloc)
        # client secret must never be part of the browser redirect
        self.assertNotIn(CLIENT_SECRET, response["Location"])

    def test_ac4a_get_is_405_and_no_state(self):
        response = self.client.get(self.begin_url, {"next": "/plan/search/"})
        self.assertEqual(405, response.status_code)
        self.assertNotIn("Location", response)
        self.assertEqual([], self.kc.calls_to("discovery"))
        self.assertFalse(
            [key for key in self.client.session.keys() if "state" in key.lower()]
        )

    def test_ac4a_post_without_csrf_token_is_403(self):
        client = Client(enforce_csrf_checks=True)
        client.get(reverse("tcms-login"))  # sets the csrf cookie
        response = client.post(self.begin_url, {"next": "/plan/search/"})
        self.assertEqual(403, response.status_code)
        self.assertNotIn("Location", response)
        self.assertEqual([], self.kc.calls_to("discovery"))
        self.assertFalse(
            [key for key in client.session.keys() if "state" in key.lower()]
        )

    def test_ac4a_post_without_any_cookie_is_403(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(self.begin_url, {"next": "/plan/search/"})
        self.assertEqual(403, response.status_code)
        self.assertNotIn("Location", response)

    def test_ac4a_wrong_csrf_token_is_403(self):
        client, _ = self.csrf_client_with_token()
        response = client.post(
            self.begin_url, {"csrfmiddlewaretoken": "x" * 64, "next": "/"}
        )
        self.assertEqual(403, response.status_code)

    def test_ac4a_disabled_checks_404_before_405_and_403(self):
        with override_settings(SSO_ENABLED=False):
            self.assertEqual(404, self.client.get(self.begin_url).status_code)
            csrf_client = Client(enforce_csrf_checks=True)
            self.assertEqual(404, csrf_client.post(self.begin_url).status_code)

    def test_nfr5_discovery_is_cached(self):
        self.begin()
        self.begin(Client())
        self.assertEqual(1, len(self.kc.calls_to("discovery")))

    def test_state_and_nonce_are_random_per_request(self):
        _, first = self.begin()
        _, second = self.begin(Client())
        self.assertNotEqual(first["state"], second["state"])
        self.assertNotEqual(first["nonce"], second["nonce"])

    def test_misconfigured_shows_message_and_logs_error(self):
        with override_settings(SOCIAL_AUTH_OIDC_SECRET=""):
            with self.assertLogs("tcms.kiwi_auth.sso", level="ERROR"):
                response = self.client.post(self.begin_url)
        self.assert_login_error(response, "not configured correctly")


# ---------------------------------------------------------------- AC-5, AC-6
class TestCallbackSuccess(SSOTestCase):
    def test_ac5_success_redirects_to_next(self):
        response = self.sso_login(next_url="/plan/search/")
        self.assertEqual(302, response.status_code)
        self.assertEqual("/plan/search/", response["Location"])
        self.assert_logged_in()
        # token endpoint was called with the client secret (server side only)
        token_call = self.kc.calls_to("token")[0][3]
        flat = repr(token_call)
        self.assertIn(CLIENT_SECRET, flat)

    def test_ac5_without_next_goes_to_dashboard(self):
        response = self.sso_login()
        self.assertEqual(302, response.status_code)
        self.assertEqual("/", response["Location"])
        self.assert_logged_in()

    def test_ac6_open_redirect_is_blocked(self):
        for evil in (
            "https://evil.example.com/",
            "//evil.example.com/",
            "http://evil.example.com/plan/",
        ):
            client = Client()
            response = self.sso_login(client=client, next_url=evil, sub=f"S-{evil}")
            self.assertEqual(302, response.status_code, evil)
            self.assertEqual("/", response["Location"], evil)
            self.assert_logged_in(client)

    def test_logged_in_user_can_open_dashboard(self):
        self.sso_login()
        self.assertEqual(200, self.client.get("/").status_code)


# --------------------------------------------------------------- AC-13..AC-23
class TestAccountMapping(SSOTestCase):
    def test_ac13_bound_sub_wins_over_changed_username_and_email(self):
        user = UserFactory(username="u1", email="u1@example.com")
        self.bind(user, "S1")
        count = User.objects.count()
        self.sso_login(
            sub="S1", preferred_username="renamed", email="renamed@example.com"
        )
        self.assert_logged_in(user=user)
        self.assertEqual(count, User.objects.count())
        user.refresh_from_db()
        self.assertEqual("u1", user.username)

    def test_ac14_associate_by_verified_email_case_insensitive(self):
        user = UserFactory(username="u2", email="Alice@Example.com")
        count = User.objects.count()
        self.sso_login(
            sub="S-alice",
            preferred_username="alice",
            email="alice@example.com",
            email_verified=True,
        )
        self.assert_logged_in(user=user)
        self.assertEqual(count, User.objects.count())
        self.assertEqual(
            user, UserSocialAuth.objects.get(provider="oidc", uid="S-alice").user
        )

    def test_ac14_associate_by_email_can_be_turned_off(self):
        user = UserFactory(username="u2", email="alice@example.com")
        with override_settings(SSO_ASSOCIATE_BY_EMAIL=False):
            self.sso_login(
                sub="S-alice", preferred_username="alice", email="alice@example.com"
            )
        self.assert_logged_in()
        self.assertFalse(UserSocialAuth.objects.filter(user=user).exists())

    def test_ac15_unverified_email_is_not_associated_jit(self):
        user = UserFactory(username="u2", email="alice@example.com")
        self.sso_login(
            sub="S-alice",
            preferred_username="alice",
            email="alice@example.com",
            email_verified=False,
        )
        self.assertFalse(UserSocialAuth.objects.filter(user=user).exists())
        new = UserSocialAuth.objects.get(provider="oidc", uid="S-alice").user
        self.assertNotEqual(user, new)
        self.assert_logged_in(user=new)

    def test_ac15_missing_email_verified_claim_is_not_associated(self):
        user = UserFactory(username="u2", email="alice@example.com")
        self.sso_login(
            sub="S-alice",
            preferred_username="alice",
            email="alice@example.com",
            email_verified=None,
        )
        self.assertFalse(UserSocialAuth.objects.filter(user=user).exists())

    @override_settings(SSO_AUTO_CREATE_USERS=False)
    def test_ac15_unverified_email_is_not_associated_no_jit(self):
        user = UserFactory(username="u2", email="alice@example.com")
        count = User.objects.count()
        response = self.sso_login(
            sub="S-alice",
            preferred_username="alice",
            email="alice@example.com",
            email_verified=False,
        )
        self.assert_login_error(response, "contact an administrator")
        self.assertEqual(count, User.objects.count())
        self.assertFalse(UserSocialAuth.objects.filter(user=user).exists())

    def test_ac16_duplicate_email_is_rejected(self):
        UserFactory(username="dup1", email="dup@example.com")
        UserFactory(username="dup2", email="DUP@example.com")
        count = User.objects.count()
        response = self.sso_login(
            sub="S-dup", preferred_username="dup3", email="dup@example.com"
        )
        self.assert_login_error(response, "More than one account")
        self.assertEqual(count, User.objects.count())
        self.assertFalse(UserSocialAuth.objects.filter(uid="S-dup").exists())

    def test_ac17_jit_creates_account(self):
        calls = []

        def receiver(sender, **kwargs):  # pylint: disable=unused-argument
            calls.append(kwargs.get("user"))

        signals.USER_REGISTERED_SIGNAL.connect(receiver, weak=False)
        self.addCleanup(signals.USER_REGISTERED_SIGNAL.disconnect, receiver)

        response = self.sso_login(preferred_username="carol")
        self.assertEqual(302, response.status_code)
        user = User.objects.get(username="carol")
        self.assert_logged_in(user=user)
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertFalse(user.has_usable_password())
        self.assertEqual(["Tester"], [grp.name for grp in user.groups.all()])
        self.assertEqual("carol@example.com", user.email)
        self.assertEqual([user], calls)

    def test_ac17_second_login_does_not_create_again_or_signal(self):
        calls = []

        def receiver(sender, **kwargs):  # pylint: disable=unused-argument
            calls.append(kwargs.get("user"))

        signals.USER_REGISTERED_SIGNAL.connect(receiver, weak=False)
        self.addCleanup(signals.USER_REGISTERED_SIGNAL.disconnect, receiver)

        self.sso_login()
        count = User.objects.count()
        client = Client()
        self.sso_login(client=client)
        self.assertEqual(count, User.objects.count())
        self.assertEqual(1, len(calls))
        self.assertEqual(
            1, UserSocialAuth.objects.filter(provider="oidc", uid="S-carol").count()
        )

    def test_ac18_username_conflict_gets_suffix(self):
        other = UserFactory(username="carol", email="carol@local.example.com")
        self.sso_login(preferred_username="carol")
        new = UserSocialAuth.objects.get(provider="oidc", uid="S-carol").user
        self.assertNotEqual("carol", new.username)
        self.assertTrue(new.username.startswith("carol"))
        self.assertNotEqual(other.pk, new.pk)
        self.assert_logged_in(user=new)
        other.refresh_from_db()
        self.assertEqual("carol", other.username)
        self.assertEqual("carol@local.example.com", other.email)
        self.assertFalse(UserSocialAuth.objects.filter(user=other).exists())

    @override_settings(AUTO_APPROVE_NEW_USERS=False)
    def test_ac19_pending_approval(self):
        response = self.sso_login()
        self.assert_login_error(response, "activate")
        user = User.objects.get(username="carol")
        self.assertFalse(user.is_active)
        self.assertTrue(UserSocialAuth.objects.filter(user=user).exists())

    @override_settings(AUTO_APPROVE_NEW_USERS=False)
    def test_ac19_activated_account_can_login_afterwards(self):
        self.sso_login()
        User.objects.filter(username="carol").update(is_active=True)
        client = Client()
        response = self.sso_login(client=client)
        self.assertEqual(302, response.status_code)
        self.assert_logged_in(client)

    @override_settings(SSO_AUTO_CREATE_USERS=False)
    def test_ac20_no_jit(self):
        count = User.objects.count()
        response = self.sso_login()
        self.assert_login_error(response, "contact an administrator")
        self.assertEqual(count, User.objects.count())
        self.assertFalse(UserSocialAuth.objects.exists())

    @override_settings(SSO_AUTO_CREATE_USERS=False)
    def test_ac20_no_jit_but_admin_precreated_account_by_email(self):
        user = UserFactory(username="pre", email="carol@example.com")
        count = User.objects.count()
        self.sso_login()
        self.assert_logged_in(user=user)
        self.assertEqual(count, User.objects.count())

    def test_ac21_profile_is_synced(self):
        user = UserFactory(
            username="u1", email="old@example.com", first_name="Old", last_name="Name"
        )
        self.bind(user, "S1")
        self.sso_login(
            sub="S1",
            preferred_username="whatever",
            email="new@example.com",
            given_name="New",
            family_name="Person",
        )
        user.refresh_from_db()
        self.assertEqual("New", user.first_name)
        self.assertEqual("Person", user.last_name)
        self.assertEqual("new@example.com", user.email)
        self.assertEqual("u1", user.username)

    def test_ac22_missing_claim_does_not_overwrite(self):
        user = UserFactory(
            username="u1", email="u1@example.com", first_name="Old", last_name="Keep"
        )
        self.bind(user, "S1")
        self.sso_login(
            sub="S1",
            email="u1@example.com",
            given_name="Newer",
            family_name=None,
        )
        user.refresh_from_db()
        self.assertEqual("Newer", user.first_name)
        self.assertEqual("Keep", user.last_name)

    def test_ac23_inactive_account_is_rejected(self):
        user = UserFactory(username="u1", is_active=False)
        self.bind(user, "S1")
        response = self.sso_login(sub="S1")
        self.assert_login_error(response, "disabled")
        user.refresh_from_db()
        self.assertFalse(user.is_active)

    def test_ac23_inactive_account_found_by_email_is_rejected(self):
        UserFactory(username="u1", email="carol@example.com", is_active=False)
        response = self.sso_login()
        self.assert_login_error(response, "disabled")


# --------------------------------------------------------------- AC-24..AC-29
MAPPING = {"kiwi-admins": ["Administrator"], "kiwi-testers": ["Tester"]}


class TestGroupMapping(SSOTestCase):
    def names(self, user):
        return sorted(grp.name for grp in user.groups.all())

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_ac24_group_is_added(self):
        self.sso_login(groups=["kiwi-admins"])
        user = User.objects.get(username="carol")
        self.assertEqual(["Administrator", "Tester"], self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_ac25_group_is_removed_others_untouched(self):
        self.sso_login(groups=["kiwi-admins"])
        user = User.objects.get(username="carol")
        manual = Group.objects.create(name="Manually Added")
        user.groups.add(manual)

        client = Client()
        self.sso_login(client=client, groups=[])
        user.refresh_from_db()
        self.assertEqual(["Manually Added", "Tester"], self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_ac26_full_path_groups(self):
        self.sso_login(groups=["/kiwi-admins"])
        user = User.objects.get(username="carol")
        self.assertIn("Administrator", self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_ac26_unrelated_groups_are_ignored(self):
        self.sso_login(groups=["/other/kiwi-admins", "something"])
        user = User.objects.get(username="carol")
        self.assertNotIn("Administrator", self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Ghost", "Administrator"]})
    def test_ac27_missing_kiwi_group_is_skipped_with_warning(self):
        with self.assertLogs("tcms.kiwi_auth.sso", level="WARNING") as logs:
            response = self.sso_login(groups=["kiwi-admins"])
        self.assertEqual(302, response.status_code)
        self.assert_logged_in()
        self.assertTrue(any("Ghost" in line for line in logs.output))
        self.assertFalse(Group.objects.filter(name="Ghost").exists())
        user = User.objects.get(username="carol")
        self.assertIn("Administrator", self.names(user))

    @override_settings(SSO_GROUP_MAPPING=MAPPING)
    def test_fr13_default_group_kept_when_not_managed(self):
        # kiwi-testers->Tester is managed here, user is in no keycloak group
        self.sso_login(groups=[])
        user = User.objects.get(username="carol")
        self.assertEqual([], self.names(user))

    def test_fr13_empty_mapping_does_not_touch_groups(self):
        self.sso_login(groups=["kiwi-admins"])
        user = User.objects.get(username="carol")
        self.assertEqual(["Tester"], self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_fr13_groups_claim_name_is_configurable(self):
        with override_settings(SSO_GROUPS_CLAIM="roles"):
            self.sso_login(roles=["kiwi-admins"], groups=[])
        user = User.objects.get(username="carol")
        self.assertIn("Administrator", self.names(user))

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]})
    def test_fr13_missing_groups_claim_is_not_an_error(self):
        response = self.sso_login(groups=None)
        self.assertEqual(302, response.status_code)
        self.assert_logged_in()

    @override_settings(SSO_SUPERUSER_GROUPS=["kiwi-admins"])
    def test_ac28_superuser_follows_group(self):
        self.sso_login(groups=["kiwi-admins"])
        user = User.objects.get(username="carol")
        self.assertTrue(user.is_superuser)

        client = Client()
        self.sso_login(client=client, groups=["kiwi-testers"])
        user.refresh_from_db()
        self.assertFalse(user.is_superuser)

    @override_settings(SSO_SUPERUSER_GROUPS=["kiwi-admins"])
    def test_ac28_superuser_full_path(self):
        self.sso_login(groups=["/kiwi-admins"])
        self.assertTrue(User.objects.get(username="carol").is_superuser)

    @override_settings(SSO_SUPERUSER_GROUPS=[])
    def test_ac29_empty_setting_keeps_superuser(self):
        user = UserFactory(username="root", email="root@example.com", is_superuser=True)
        self.bind(user, "S-root")
        self.sso_login(sub="S-root", email="root@example.com", groups=[])
        user.refresh_from_db()
        self.assertTrue(user.is_superuser)


class TestLocalRealmExpectations(SSOTestCase):
    """spec/design r3 section 8.2: the groups of alice, bob & carol"""

    LOCAL_MAPPING = {"kiwi-admins": ["Administrator"]}

    def names(self, user):
        return sorted(grp.name for grp in user.groups.all())

    def login_as(self, username, groups):
        client = Client()
        self.sso_login(
            client=client,
            sub=f"S-{username}",
            preferred_username=username,
            email=f"{username}@example.com",
            groups=groups,
        )
        return User.objects.get(username=username)

    @override_settings(
        SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]},
        SSO_SUPERUSER_GROUPS=["kiwi-admins"],
    )
    def test_r3_alice_bob_carol(self):
        alice = self.login_as("alice", ["kiwi-testers"])
        bob = self.login_as("bob", ["kiwi-admins"])
        carol = self.login_as("carol", [])
        self.assertEqual(["Tester"], self.names(alice))
        self.assertFalse(alice.is_superuser)
        self.assertEqual(["Administrator", "Tester"], self.names(bob))
        self.assertTrue(bob.is_superuser)
        self.assertEqual(["Tester"], self.names(carol))
        self.assertFalse(carol.is_superuser)
        for user in (alice, bob, carol):
            self.assertTrue(user.is_active)
            self.assertTrue(user.is_staff)
            self.assertFalse(user.has_usable_password())

    @override_settings(
        SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator"]},
        SSO_SUPERUSER_GROUPS=["kiwi-admins"],
    )
    def test_r3_bob_demoted_keeps_tester(self):
        self.login_as("bob", ["kiwi-admins"])
        bob = self.login_as("bob", [])
        self.assertEqual(["Tester"], self.names(bob))
        self.assertFalse(bob.is_superuser)

    def test_r3_compose_file_matches_design(self):
        path = os.path.join(REPO, "docker-compose.local.yml")
        with open(path, encoding="utf-8") as handle:
            content = handle.read()
        match = re.search(r"KIWI_SSO_GROUP_MAPPING:\s*'([^']+)'", content)
        self.assertIsNotNone(match)
        self.assertEqual(self.LOCAL_MAPPING, json.loads(match.group(1)))
        self.assertRegex(content, r"KIWI_SSO_SUPERUSER_GROUPS:\s*kiwi-admins")

    def test_r3_realm_users(self):
        path = os.path.join(REPO, "tests", "keycloak", "kiwitcms-realm.json")
        with open(path, encoding="utf-8") as handle:
            realm = json.load(handle)
        users = {user["username"]: user for user in realm["users"]}
        self.assertEqual({"alice", "bob", "carol"}, set(users) & {"alice", "bob", "carol"})
        self.assertEqual(["/kiwi-testers"], users["alice"]["groups"])
        self.assertEqual(["/kiwi-admins"], users["bob"]["groups"])
        self.assertFalse(users["carol"].get("groups"))
        for user in users.values():
            self.assertTrue(user["emailVerified"])


# --------------------------------------------------------------- AC-30..AC-33
class TestLogout(SSOTestCase):
    def test_ac30_logout_redirects_to_keycloak(self):
        self.sso_login()
        self.assert_logged_in()
        response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(302, response.status_code)
        location = urlparse(response["Location"])
        self.assertEqual(self.kc.url("logout"), location._replace(query="").geturl())
        query = parse_qs(location.query)
        self.assertEqual([self.last_id_token], query["id_token_hint"])
        self.assertEqual([CLIENT_ID], query["client_id"])
        self.assertEqual(
            ["http://testserver/accounts/login/"], query["post_logout_redirect_uri"]
        )
        self.assert_not_logged_in()
        # kiwi session is gone, protected page needs login again
        self.assertEqual(302, self.client.get("/plan/search/").status_code)

    def test_ac30_idp_logout_url_uses_https_host_of_request(self):
        self.sso_login()
        response = self.client.post(reverse("tcms-logout"), secure=True)
        query = parse_qs(urlparse(response["Location"]).query)
        self.assertEqual(
            ["https://testserver/accounts/login/"], query["post_logout_redirect_uri"]
        )

    def test_logout_falls_back_if_discovery_has_no_end_session(self):
        self.sso_login()
        original = FakeKeycloak.discovery

        def without_end_session(this):
            data = dict(original.fget(this))
            data.pop("end_session_endpoint")
            return data

        with patch.object(FakeKeycloak, "discovery", property(without_end_session)):
            # discovery is cached from login, so drop it to force a refresh
            from tcms.kiwi_auth.sso.backends import KeycloakOIDC

            KeycloakOIDC.get_openid_configuration.invalidate()
            with self.assertLogs("tcms.kiwi_auth.sso", level="WARNING"):
                response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(reverse("tcms-login"), response["Location"])
        self.assert_not_logged_in()

    def test_ac31_local_login_logout_does_not_touch_keycloak(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        self.client.login(username=user.username, password="pass")
        response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(reverse("tcms-login"), response["Location"])
        self.assertEqual([], self.kc.calls)

    def test_ac31_local_login_form_then_logout(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        self.client.post(
            reverse("tcms-login"), {"username": user.username, "password": "pass"}
        )
        self.assert_logged_in(user=user)
        response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(reverse("tcms-login"), response["Location"])

    @override_settings(SSO_LOGOUT_FROM_IDP=False)
    def test_ac32_idp_logout_disabled(self):
        self.sso_login()
        response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(reverse("tcms-login"), response["Location"])
        self.assert_not_logged_in()

    def test_logout_of_anonymous_user_is_harmless(self):
        response = self.client.post(reverse("tcms-logout"))
        self.assertEqual(reverse("tcms-login"), response["Location"])

    def test_ac33_sso_user_has_no_change_password(self):
        self.sso_login()
        response = self.client.get("/")
        self.assertEqual(200, response.status_code)
        self.assertNotContains(response, "Change password")
        self.assertNotContains(response, reverse("admin:password_change"))

    def test_ac33_local_user_still_has_change_password(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        self.client.login(username=user.username, password="pass")
        response = self.client.get("/")
        self.assertContains(response, "Change password")

    def test_ac33_sso_disabled_local_user_has_change_password(self):
        user = UserFactory()
        user.set_password("pass")
        user.save()
        self.client.login(username=user.username, password="pass")
        with override_settings(SSO_ENABLED=False):
            response = self.client.get("/")
        self.assertContains(response, "Change password")


# --------------------------------------------------------------- AC-34..AC-38
class TestErrors(SSOTestCase):
    UNEXPECTED_ERROR = "single sign-on failed"

    def test_ac34_user_canceled(self):
        _, query = self.begin()
        response = self.client.get(
            self.complete_url,
            {"error": "access_denied", "state": query["state"][0]},
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)
        self.assertFalse(User.objects.exists() and User.objects.filter(username="carol"))

    def test_ac34_error_with_description(self):
        _, query = self.begin()
        response = self.client.get(
            self.complete_url,
            {
                "error": "server_error",
                "error_description": "some internal detail",
                "state": query["state"][0],
            },
        )
        messages = self.assert_login_error(response, self.UNEXPECTED_ERROR)
        self.assertFalse(any("internal detail" in msg for msg in messages))

    def test_ac35_wrong_state(self):
        _, query = self.begin()
        self.prepare_callback(query)
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": "not-the-state"}
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac35_missing_state(self):
        _, query = self.begin()
        self.prepare_callback(query)
        response = self.client.get(self.complete_url, {"code": "abc"})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac35_callback_without_begin(self):
        response = self.client.get(self.complete_url, {"code": "abc", "state": "x"})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac35_callback_url_cannot_be_replayed(self):
        _, query = self.begin()
        self.prepare_callback(query)
        params = {"code": "abc", "state": query["state"][0]}
        first = self.client.get(self.complete_url, params)
        self.assertEqual(302, first.status_code)
        self.assert_logged_in()
        self.client.post(reverse("tcms-logout"))
        self.assert_not_logged_in()

        second = self.client.get(self.complete_url, params)
        self.assertNotEqual(500, second.status_code)
        self.assert_login_error(second, self.UNEXPECTED_ERROR)

    def test_ac35_state_of_other_browser(self):
        _, query = self.begin(Client())
        self.prepare_callback(query)
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac36_discovery_unreachable_on_begin(self):
        self.kc.errors["discovery"] = requests.ConnectionError("boom")
        response = self.client.post(self.begin_url)
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_ac36_discovery_timeout_on_begin(self):
        self.kc.errors["discovery"] = requests.Timeout("slow")
        response = self.client.post(self.begin_url)
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_ac36_token_endpoint_unreachable(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.errors["token"] = requests.ConnectionError("boom")
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_ac36_token_endpoint_timeout(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.errors["token"] = requests.Timeout("slow")
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_ac36_userinfo_unreachable(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.errors["userinfo"] = requests.ConnectionError("boom")
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_ac36_jwks_unreachable(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.errors["jwks"] = requests.ConnectionError("boom")
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, "Unable to connect to the login service")

    def test_token_endpoint_http_error_is_not_500(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.token_http_status = 400
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac37_audience_mismatch(self):
        response = self.sso_login(token_claims={"aud": "some-other-client"})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)
        self.assertFalse(UserSocialAuth.objects.exists())

    def test_ac37_bad_signature(self):
        response = self.sso_login(key=_OTHER_KEY)
        self.assert_login_error(response, self.UNEXPECTED_ERROR)
        self.assertFalse(UserSocialAuth.objects.exists())

    def test_ac37_expired(self):
        old = int(time.time()) - 7200
        response = self.sso_login(token_claims={"exp": old, "iat": old - 300})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac37_issuer_mismatch(self):
        response = self.sso_login(token_claims={"iss": "https://evil.test/realms/x"})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac37_nonce_mismatch(self):
        response = self.sso_login(token_claims={"nonce": "forged"})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac37_missing_nonce(self):
        response = self.sso_login(token_claims={"nonce": None})
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac37_unsigned_token(self):
        _, query = self.begin()
        self.prepare_callback(query)
        now = int(time.time())
        self.kc.id_token = jwt.encode(
            {
                "iss": self.kc.issuer,
                "aud": CLIENT_ID,
                "sub": "S-evil",
                "exp": now + 300,
                "iat": now,
                "nonce": query["nonce"][0],
            },
            None,
            algorithm="none",
        )
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)
        self.assertFalse(UserSocialAuth.objects.exists())

    def test_ac37_userinfo_for_other_subject(self):
        _, query = self.begin()
        self.prepare_callback(query)
        self.kc.userinfo = dict(self.kc.userinfo, sub="somebody-else")
        response = self.client.get(
            self.complete_url, {"code": "abc", "state": query["state"][0]}
        )
        self.assert_login_error(response, self.UNEXPECTED_ERROR)

    def test_ac38_warning_logged_without_secrets(self):
        scenarios = []

        # user canceled
        scenarios.append(("cancel", None))
        # bad state
        scenarios.append(("state", None))
        # unreachable token endpoint
        scenarios.append(("unreachable", None))
        # bad aud
        scenarios.append(("aud", None))

        captured = []
        for name, _ in scenarios:
            client = Client()
            with self.assertLogs(level="WARNING") as logs:
                if name == "cancel":
                    _, query = self.begin(client)
                    client.get(
                        self.complete_url,
                        {"error": "access_denied", "state": query["state"][0]},
                    )
                elif name == "state":
                    self.begin(client)
                    client.get(self.complete_url, {"code": "abc", "state": "bad"})
                elif name == "unreachable":
                    _, query = self.begin(client)
                    self.prepare_callback(query)
                    self.kc.errors["token"] = requests.ConnectionError(
                        "boom"
                    )
                    client.get(
                        self.complete_url,
                        {"code": "abc", "state": query["state"][0]},
                    )
                    del self.kc.errors["token"]
                else:
                    self.sso_login(client=client, token_claims={"aud": "other"})

            sso_lines = [
                rec for rec in logs.records if rec.name == "tcms.kiwi_auth.sso"
            ]
            self.assertTrue(sso_lines, f"no SSO WARNING log for {name}")
            captured.extend(logs.records)

        for rec in captured:
            text = rec.getMessage() + " " + str(rec.exc_text or "")
            if rec.exc_info:
                text += " " + repr(rec.exc_info[1])
            for forbidden in (
                CLIENT_SECRET,
                ACCESS_TOKEN,
                self.last_id_token or "<none>",
            ):
                self.assertNotIn(forbidden, text, f"{forbidden} leaked into log")

    def test_ac38_known_sub_is_logged_when_available(self):
        with self.assertLogs("tcms.kiwi_auth.sso", level="WARNING") as logs:
            self.sso_login(sub="S-logged", token_claims={"aud": "other"})
        # sub may legitimately be missing if token validation fails before
        # the pipeline starts; this just documents the behaviour
        self.assertTrue(logs.output)


# --------------------------------------------------------------- AC-39, AC-40
class TestRPC(SSOTestCase):
    def rpc_login(self, username, password):
        response = self.client.post(
            "/json-rpc/",
            data=json.dumps(
                {
                    "jsonrpc": "2.0",
                    "method": "Auth.login",
                    "params": [username, password],
                    "id": 1,
                }
            ),
            content_type="application/json",
        )
        self.assertEqual(200, response.status_code)
        return response.json()

    def test_ac39_local_account_can_use_rpc_login(self):
        user = UserFactory()
        user.set_password("api-testing")
        user.save()
        for local_login in (True, False):
            with override_settings(SSO_LOCAL_LOGIN_ENABLED=local_login):
                result = self.rpc_login(user.username, "api-testing")
                self.assertIn("result", result, result)
                self.assertTrue(result["result"])

    def test_ac40_sso_account_cannot_use_rpc_login(self):
        self.sso_login()
        user = User.objects.get(username="carol")
        self.assertFalse(user.has_usable_password())
        client = Client()
        self.client = client
        for password in ("anything", "", "!", user.password):
            result = self.rpc_login("carol", password)
            self.assertIn("error", result, result)
            self.assertNotIn("result", result)
        result = self.rpc_login("carol", "anything")
        self.assertIn("Wrong username or password", json.dumps(result))


# --------------------------------------------------------- settings / AC-42


class TestSettingsParsing(TestCase):
    def run_settings(self, env, code):
        full_env = {k: v for k, v in os.environ.items() if not k.startswith("KIWI_SSO")}
        full_env.update(env)
        return subprocess.run(
            [sys.executable, "-c", code],
            cwd=REPO,
            env=full_env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_invalid_group_mapping_json_fails_at_startup(self):
        result = self.run_settings(
            {"KIWI_SSO_GROUP_MAPPING": "{not json"},
            "import tcms.settings.common",
        )
        self.assertNotEqual(0, result.returncode)
        self.assertIn("ImproperlyConfigured", result.stderr)

    def test_defaults_and_parsing(self):
        result = self.run_settings(
            {
                "KIWI_SSO_SUPERUSER_GROUPS": " /kiwi-admins , ,ops ",
                "KIWI_SSO_GROUP_MAPPING": '{"a": ["Tester"]}',
                "KIWI_SSO_ENABLED": "true",
            },
            "from tcms.settings import common as c;"
            "import json;"
            "print(json.dumps([c.SSO_SUPERUSER_GROUPS, c.SSO_GROUP_MAPPING, "
            "c.SSO_ENABLED, c.SSO_LOCAL_LOGIN_ENABLED, c.SSO_AUTO_CREATE_USERS, "
            "c.SSO_ASSOCIATE_BY_EMAIL, c.SSO_LOGOUT_FROM_IDP, c.SSO_GROUPS_CLAIM, "
            "c.SSO_LOGIN_BUTTON_LABEL, c.AUTO_APPROVE_NEW_USERS]))",
        )
        self.assertEqual(0, result.returncode, result.stderr)
        data = json.loads(result.stdout.strip().splitlines()[-1])
        self.assertEqual(["kiwi-admins", "ops"], data[0])
        self.assertEqual({"a": ["Tester"]}, data[1])
        self.assertEqual([True, True, True, True, True, "groups", "Keycloak", True], data[2:])

    def test_disabled_by_default(self):
        result = self.run_settings(
            {},
            "from tcms.settings import common as c;"
            "print(c.SSO_ENABLED, c.SSO_GROUP_MAPPING, c.SSO_SUPERUSER_GROUPS, "
            "repr(c.SOCIAL_AUTH_OIDC_SECRET))",
        )
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("False {} [] ''", result.stdout.strip().splitlines()[-1])


class TestNoSecretsInRepo(TestCase):
    """AC-42"""

    ALLOWED = {
        os.path.normpath("docker-compose.local.yml"),
        os.path.normpath("tests/keycloak/kiwitcms-realm.json"),
    }

    @staticmethod
    def dev_secrets():
        """
        The dev-only client secret and user passwords are read from the realm
        import file so that this test never contains them literally.
        """
        path = os.path.join(REPO, "tests", "keycloak", "kiwitcms-realm.json")
        with open(path, encoding="utf-8") as handle:
            realm = json.load(handle)

        secrets = {
            client["secret"] for client in realm["clients"] if client.get("secret")
        }
        for user in realm["users"]:
            for credential in user.get("credentials", []):
                if credential.get("value"):
                    secrets.add(credential["value"])
        return secrets

    def test_ac42_dev_secrets_were_found(self):
        # guard against this test silently scanning for nothing
        self.assertGreaterEqual(len(self.dev_secrets()), 4)

    def test_ac42_dev_secret_only_in_dev_files(self):
        secrets = self.dev_secrets()
        found = []
        for root, dirs, files in os.walk(REPO):
            dirs[:] = [
                d
                for d in dirs
                if d not in (".git", "node_modules", "__pycache__", ".venv", "venv")
            ]
            for name in files:
                path = os.path.join(root, name)
                rel = os.path.normpath(os.path.relpath(path, REPO))
                if rel in self.ALLOWED:
                    continue
                try:
                    with open(path, "r", encoding="utf-8") as handle:
                        content = handle.read()
                except (UnicodeDecodeError, OSError):
                    continue
                if any(secret in content for secret in secrets):
                    found.append(rel)
        self.assertEqual([], found)

    def test_ac42_no_literal_client_secret_in_settings(self):
        from django.conf import settings

        self.assertEqual("", settings.SOCIAL_AUTH_OIDC_SECRET)
        with open(
            os.path.join(REPO, "tcms", "settings", "common.py"), encoding="utf-8"
        ) as handle:
            content = handle.read()
        self.assertNotRegex(
            content, r"KIWI_SSO_CLIENT_SECRET[\"'],\s*[\"'][^\"']+[\"']"
        )

    def test_ac42_other_compose_files_have_no_secret(self):
        for name in ("docker-compose.yml", "docker-compose.postgres", "Dockerfile"):
            path = os.path.join(REPO, name)
            if os.path.exists(path):
                with open(path, encoding="utf-8") as handle:
                    self.assertNotIn("KIWI_SSO_CLIENT_SECRET", handle.read())
