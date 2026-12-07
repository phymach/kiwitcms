# -*- coding: utf-8 -*-
# pylint: disable=invalid-name, too-many-public-methods, protected-access
# pylint: disable=nested-function-found, objects-update-used
"""
Basic unit tests for single sign-on via Keycloak / OpenID Connect.
Acceptance tests are maintained separately; nothing here talks to a real IdP.
"""

from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.http import Http404
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse
from social_django.models import UserSocialAuth

from tcms.kiwi_auth.sso import pipeline
from tcms.kiwi_auth.sso.backends import KeycloakOIDC
from tcms.kiwi_auth.sso.exceptions import (
    SSOAccountInactive,
    SSOAccountNotProvisioned,
    SSOAccountPendingApproval,
    SSOAmbiguousEmail,
)
from tcms.kiwi_auth.sso.utils import (
    build_idp_logout_url,
    local_login_enabled,
    normalize_group,
    require_local_login,
    sso_enabled,
)
from tcms.tests.factories import UserFactory

User = get_user_model()

ISSUER = "https://kc.example.com/realms/kiwitcms"
OIDC_CONFIG = {
    "issuer": ISSUER,
    "authorization_endpoint": f"{ISSUER}/protocol/openid-connect/auth",
    "token_endpoint": f"{ISSUER}/protocol/openid-connect/token",
    "userinfo_endpoint": f"{ISSUER}/protocol/openid-connect/userinfo",
    "jwks_uri": f"{ISSUER}/protocol/openid-connect/certs",
    "end_session_endpoint": f"{ISSUER}/protocol/openid-connect/logout",
}

SSO_ON = {
    "SSO_ENABLED": True,
    "SOCIAL_AUTH_OIDC_OIDC_ENDPOINT": ISSUER,
    "SOCIAL_AUTH_OIDC_KEY": "kiwitcms",
    "SOCIAL_AUTH_OIDC_SECRET": "unit-test-client-secret",
}


class FakeStrategy:
    def __init__(self):
        self.session = {}
        self.request = None

    def session_set(self, name, value):
        self.session[name] = value

    def session_pop(self, name):
        return self.session.pop(name, None)


def fake_backend(id_token=None):
    backend = MagicMock()
    backend.id_token = id_token
    return backend


class TestUtils(TestCase):
    @override_settings(SSO_ENABLED=False, SSO_LOCAL_LOGIN_ENABLED=False)
    def test_local_login_always_enabled_when_sso_disabled(self):
        self.assertFalse(sso_enabled())
        self.assertTrue(local_login_enabled())

    @override_settings(SSO_ENABLED=True, SSO_LOCAL_LOGIN_ENABLED=False)
    def test_local_login_can_be_disabled(self):
        self.assertTrue(sso_enabled())
        self.assertFalse(local_login_enabled())

    def test_normalize_group(self):
        self.assertEqual(normalize_group(" /kiwi-admins "), "kiwi-admins")
        self.assertEqual(normalize_group("//a/b"), "a/b")

    @override_settings(SSO_ENABLED=True, SSO_LOCAL_LOGIN_ENABLED=False)
    def test_require_local_login(self):
        view = require_local_login(lambda request: "ok")
        with self.assertRaises(Http404):
            view(RequestFactory().get("/"))

    @override_settings(**SSO_ON)
    def test_build_idp_logout_url(self):
        request = RequestFactory().get("/", secure=True)
        request.session = self.client.session
        with patch.object(KeycloakOIDC, "oidc_config", return_value=OIDC_CONFIG):
            url = build_idp_logout_url(request, "the-id-token")

        parts = urlsplit(url)
        query = parse_qs(parts.query)
        self.assertEqual(
            f"{parts.scheme}://{parts.netloc}{parts.path}",
            OIDC_CONFIG["end_session_endpoint"],
        )
        self.assertEqual(query["id_token_hint"], ["the-id-token"])
        self.assertEqual(query["client_id"], ["kiwitcms"])
        self.assertEqual(
            query["post_logout_redirect_uri"], ["https://testserver/accounts/login/"]
        )

    @override_settings(**SSO_ON)
    def test_build_idp_logout_url_returns_none_on_error(self):
        request = RequestFactory().get("/")
        request.session = self.client.session
        with patch.object(KeycloakOIDC, "oidc_config", side_effect=OSError):
            self.assertIsNone(build_idp_logout_url(request, "x"))


@override_settings(
    SSO_ASSOCIATE_BY_EMAIL=True,
    SSO_AUTO_CREATE_USERS=True,
    SSO_GROUP_MAPPING={},
    SSO_SUPERUSER_GROUPS=[],
    SSO_GROUPS_CLAIM="groups",
)
class TestPipeline(TestCase):
    def setUp(self):
        self.strategy = FakeStrategy()

    def test_associate_by_verified_email(self):
        user = UserFactory(email="Alice@Example.com")
        result = pipeline.associate_by_verified_email(
            self.strategy,
            fake_backend(),
            {"email": "alice@example.com"},
            {"email_verified": True},
        )
        self.assertEqual(result, {"user": user, "is_new": False})

    def test_associate_by_email_requires_verified(self):
        UserFactory(email="bob@example.com")
        result = pipeline.associate_by_verified_email(
            self.strategy,
            fake_backend(),
            {"email": "bob@example.com"},
            {"email_verified": False},
        )
        self.assertIsNone(result)

    def test_associate_by_email_reads_id_token(self):
        user = UserFactory(email="dan@example.com")
        result = pipeline.associate_by_verified_email(
            self.strategy,
            fake_backend({"email_verified": True}),
            {"email": "dan@example.com"},
            {},
        )
        self.assertEqual(result["user"], user)

    def test_associate_by_email_ambiguous(self):
        UserFactory(email="same@example.com")
        UserFactory(email="SAME@example.com")
        with self.assertRaises(SSOAmbiguousEmail):
            pipeline.associate_by_verified_email(
                self.strategy,
                fake_backend(),
                {"email": "same@example.com"},
                {"email_verified": True},
            )

    @override_settings(SSO_ASSOCIATE_BY_EMAIL=False)
    def test_associate_by_email_disabled(self):
        UserFactory(email="eve@example.com")
        self.assertIsNone(
            pipeline.associate_by_verified_email(
                self.strategy,
                fake_backend(),
                {"email": "eve@example.com"},
                {"email_verified": True},
            )
        )

    @override_settings(SSO_AUTO_CREATE_USERS=False)
    def test_require_provisioned_user(self):
        with self.assertRaises(SSOAccountNotProvisioned):
            pipeline.require_provisioned_user(self.strategy, fake_backend(), {}, {})

        # existing user is fine
        pipeline.require_provisioned_user(
            self.strategy, fake_backend(), {}, {}, user=UserFactory()
        )

    @override_settings(AUTO_APPROVE_NEW_USERS=False)
    def test_initiate_new_user_pending_approval(self):
        user = UserFactory(is_staff=False)
        with patch("tcms.kiwi_auth.sso.pipeline.USER_REGISTERED_SIGNAL") as signal:
            pipeline.initiate_new_user(
                self.strategy, fake_backend(), {}, {}, user=user, is_new=True
            )
            signal.send.assert_called_once()

        user.refresh_from_db()
        self.assertFalse(user.is_active)
        self.assertTrue(user.is_staff)
        self.assertTrue(user.groups.filter(name="Tester").exists())

    def test_sync_profile(self):
        user = UserFactory(first_name="Old", last_name="Name", email="old@example.com")
        pipeline.sync_profile(
            self.strategy,
            fake_backend(),
            {},
            {"given_name": "New", "email": "new@example.com"},
            user=user,
        )
        user.refresh_from_db()
        self.assertEqual(user.first_name, "New")
        self.assertEqual(user.last_name, "Name")  # missing claim isn't overwritten
        self.assertEqual(user.email, "new@example.com")

    @override_settings(SSO_GROUP_MAPPING={"kiwi-admins": ["Administrator", "Ghost"]})
    def test_sync_groups_adds_and_removes_managed_groups(self):
        admin_group, _ = Group.objects.get_or_create(name="Administrator")
        tester_group, _ = Group.objects.get_or_create(name="Tester")
        user = UserFactory(groups=[tester_group])

        with self.assertLogs("tcms.kiwi_auth.sso", level="WARNING") as logs:
            pipeline.sync_groups(
                self.strategy,
                fake_backend(),
                {},
                {"groups": ["/kiwi-admins"]},
                user=user,
            )
        self.assertIn("Ghost", "\n".join(logs.output))
        self.assertFalse(Group.objects.filter(name="Ghost").exists())
        self.assertTrue(user.groups.filter(pk=admin_group.pk).exists())

        pipeline.sync_groups(
            self.strategy, fake_backend(), {}, {"groups": []}, user=user
        )
        self.assertFalse(user.groups.filter(pk=admin_group.pk).exists())
        self.assertTrue(user.groups.filter(pk=tester_group.pk).exists())

    @override_settings(SSO_SUPERUSER_GROUPS=["kiwi-admins"])
    def test_sync_superuser(self):
        user = UserFactory()
        pipeline.sync_groups(
            self.strategy, fake_backend(), {}, {"groups": ["kiwi-admins"]}, user=user
        )
        user.refresh_from_db()
        self.assertTrue(user.is_superuser)

        pipeline.sync_groups(
            self.strategy, fake_backend(), {}, {"groups": ["other"]}, user=user
        )
        user.refresh_from_db()
        self.assertFalse(user.is_superuser)

    def test_superuser_untouched_without_setting(self):
        user = UserFactory(is_superuser=True)
        pipeline.sync_groups(
            self.strategy, fake_backend(), {}, {"groups": []}, user=user
        )
        user.refresh_from_db()
        self.assertTrue(user.is_superuser)

    def test_deny_inactive(self):
        user = UserFactory(is_active=False)
        with self.assertRaises(SSOAccountPendingApproval):
            pipeline.deny_inactive(
                self.strategy, fake_backend(), {}, {}, user=user, is_new=True
            )
        with self.assertRaises(SSOAccountInactive):
            pipeline.deny_inactive(
                self.strategy, fake_backend(), {}, {}, user=user, is_new=False
            )

    def test_store_id_token(self):
        self.strategy.session_set("sso_pending_sub", "S1")
        pipeline.store_id_token(self.strategy, fake_backend(), {}, {"id_token": "T"})
        self.assertEqual(self.strategy.session["sso_id_token"], "T")
        self.assertNotIn("sso_pending_sub", self.strategy.session)


class TestViewsWhenSSODisabled(TestCase):
    @override_settings(SSO_ENABLED=False)
    def test_login_page_without_sso_button(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertNotContains(response, 'id="sso-login"')
        self.assertContains(response, 'name="password"')

    @override_settings(SSO_ENABLED=False)
    def test_sso_urls_return_404(self):
        self.assertEqual(self.client.get("/login/oidc/").status_code, 404)
        self.assertEqual(self.client.post("/login/oidc/").status_code, 404)
        self.assertEqual(self.client.get("/complete/oidc/").status_code, 404)

        # 404 is checked before CSRF
        client = self.client_class(enforce_csrf_checks=True)
        self.assertEqual(client.post("/login/oidc/").status_code, 404)

    @override_settings(SSO_ENABLED=False)
    def test_admin_login_unchanged(self):
        response = self.client.get("/admin/login/")
        self.assertEqual(response.status_code, 200)


@override_settings(**SSO_ON)
class TestViewsWhenSSOEnabled(TestCase):
    def test_login_page_has_sso_button(self):
        with override_settings(SSO_LOGIN_BUTTON_LABEL="ACME SSO"):
            response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, 'id="sso-login"')
        self.assertContains(response, 'action="/login/oidc/"')
        self.assertContains(response, "Log in with ACME SSO")
        self.assertContains(response, 'name="password"')

    @override_settings(SSO_LOCAL_LOGIN_ENABLED=False)
    def test_local_login_disabled(self):
        response = self.client.get(reverse("tcms-login"))
        self.assertContains(response, 'id="sso-login"')
        self.assertNotContains(response, 'name="password"')
        self.assertNotContains(response, reverse("tcms-password_reset"))

        user = UserFactory()
        user.set_password("local-password-1234")
        user.save()
        response = self.client.post(
            reverse("tcms-login"),
            {"username": user.username, "password": "local-password-1234"},
        )
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("_auth_user_id", self.client.session)

        self.assertEqual(
            self.client.get(reverse("tcms-password_reset")).status_code, 404
        )
        self.assertEqual(
            self.client.get(reverse("password_reset_done")).status_code, 404
        )

    def test_admin_login_redirects(self):
        response = self.client.get("/admin/login/?next=/admin/")
        self.assertRedirects(
            response,
            "/accounts/login/?next=/admin/",
            fetch_redirect_response=False,
        )

    @override_settings(REGISTRATION_ENABLED=True)
    def test_register_returns_404(self):
        self.assertEqual(self.client.get("/accounts/register/").status_code, 404)
        response = self.client.get(reverse("tcms-login"))
        self.assertNotContains(response, "/accounts/register/")

    def test_begin_requires_post(self):
        self.assertEqual(self.client.get("/login/oidc/").status_code, 405)

    def test_begin_requires_csrf_token(self):
        client = self.client_class(enforce_csrf_checks=True)
        response = client.post("/login/oidc/", {"next": "/plan/search/"})
        self.assertEqual(response.status_code, 403)

    def test_begin_redirects_to_idp(self):
        with patch.object(KeycloakOIDC, "oidc_config", return_value=OIDC_CONFIG):
            response = self.client.post("/login/oidc/", {"next": "/plan/search/"})

        self.assertEqual(response.status_code, 302)
        parts = urlsplit(response["Location"])
        query = parse_qs(parts.query)
        self.assertEqual(
            f"{parts.scheme}://{parts.netloc}{parts.path}",
            OIDC_CONFIG["authorization_endpoint"],
        )
        self.assertEqual(query["client_id"], ["kiwitcms"])
        self.assertEqual(query["response_type"], ["code"])
        self.assertIn("openid", query["scope"][0].split())
        self.assertIn("state", query)
        self.assertIn("nonce", query)
        self.assertTrue(query["redirect_uri"][0].endswith("/complete/oidc/"))

    @override_settings(SOCIAL_AUTH_OIDC_SECRET="")
    def test_begin_misconfigured(self):
        with self.assertLogs("tcms.kiwi_auth.sso", level="ERROR"):
            response = self.client.post("/login/oidc/")
        self.assertRedirects(
            response, "/accounts/login/", fetch_redirect_response=False
        )


@override_settings(
    SSO_AUTO_CREATE_USERS=True,
    SSO_ASSOCIATE_BY_EMAIL=True,
    SSO_LOGOUT_FROM_IDP=True,
    SSO_GROUP_MAPPING={},
    SSO_SUPERUSER_GROUPS=[],
    AUTO_APPROVE_NEW_USERS=True,
    **SSO_ON,
)
class TestLoginFlow(TestCase):
    """Full begin -> complete round trip with the IdP mocked out"""

    def sso_login(self, claims, next_url="/plan/search/"):
        def fake_access_token(backend, *args, **kwargs):
            backend.id_token = dict(claims)
            return {"id_token": "raw.id.token", "access_token": "raw-access-token"}

        with (
            patch.object(KeycloakOIDC, "oidc_config", return_value=OIDC_CONFIG),
            patch.object(
                KeycloakOIDC,
                "request_access_token",
                autospec=True,
                side_effect=fake_access_token,
            ),
            patch.object(KeycloakOIDC, "user_data", return_value=dict(claims)),
        ):
            response = self.client.post("/login/oidc/", {"next": next_url})
            state = parse_qs(urlsplit(response["Location"]).query)["state"][0]
            return self.client.get(
                "/complete/oidc/", {"code": "the-code", "state": state}
            )

    @staticmethod
    def claims(**kwargs):
        claims = {
            "iss": ISSUER,
            "aud": "kiwitcms",
            "sub": "sub-carol",
            "preferred_username": "carol",
            "email": "carol@example.com",
            "email_verified": True,
            "given_name": "Carol",
            "family_name": "Tester",
        }
        claims.update(kwargs)
        return claims

    def test_new_user_is_created(self):
        with patch("tcms.kiwi_auth.sso.pipeline.USER_REGISTERED_SIGNAL") as signal:
            response = self.sso_login(self.claims())

        self.assertRedirects(response, "/plan/search/", fetch_redirect_response=False)
        user = User.objects.get(username="carol")
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_staff)
        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.groups.filter(name="Tester").exists())
        self.assertEqual(user.first_name, "Carol")
        self.assertTrue(
            UserSocialAuth.objects.filter(user=user, uid="sub-carol").exists()
        )
        self.assertEqual(self.client.session["sso_id_token"], "raw.id.token")
        signal.send.assert_called_once()

    def test_external_next_is_ignored(self):
        response = self.sso_login(self.claims(), next_url="https://evil.example.com/")
        self.assertNotIn("evil.example.com", response["Location"])
        self.assertIn("_auth_user_id", self.client.session)

    def test_username_collision(self):
        UserFactory(username="carol", email="other@example.com")
        self.sso_login(self.claims())
        self.assertEqual(User.objects.filter(username__startswith="carol").count(), 2)
        new_user = UserSocialAuth.objects.get(uid="sub-carol").user
        self.assertNotEqual(new_user.username, "carol")
        self.assertTrue(new_user.username.startswith("carol"))

    def test_bound_user_found_by_sub(self):
        user = UserFactory(username="u1")
        UserSocialAuth.objects.create(
            user=user, provider="oidc", uid="sub-carol", id_key="sub"
        )
        count = User.objects.count()

        self.sso_login(
            self.claims(preferred_username="renamed", email="renamed@example.com")
        )
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)
        self.assertEqual(User.objects.count(), count)
        user.refresh_from_db()
        self.assertEqual(user.username, "u1")
        self.assertEqual(user.email, "renamed@example.com")

    def test_existing_user_bound_by_email(self):
        user = UserFactory(email="Carol@Example.com")
        self.sso_login(self.claims())
        self.assertEqual(int(self.client.session["_auth_user_id"]), user.pk)
        self.assertEqual(UserSocialAuth.objects.get(uid="sub-carol").user, user)

    @override_settings(SSO_AUTO_CREATE_USERS=False)
    def test_not_provisioned(self):
        count = User.objects.count()
        response = self.sso_login(self.claims())
        self.assertRedirects(
            response, "/accounts/login/", fetch_redirect_response=False
        )
        self.assertEqual(User.objects.count(), count)
        self.assertNotIn("_auth_user_id", self.client.session)
        response = self.client.get("/accounts/login/")
        self.assertContains(response, "account yet")

    def test_inactive_user(self):
        user = UserFactory(is_active=False)
        UserSocialAuth.objects.create(
            user=user, provider="oidc", uid="sub-carol", id_key="sub"
        )
        self.sso_login(self.claims())
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertContains(
            self.client.get("/accounts/login/"), "Your account is disabled"
        )

    def test_callback_with_error(self):
        response = self.client.get(
            "/complete/oidc/", {"error": "access_denied", "state": "x"}
        )
        self.assertRedirects(
            response, "/accounts/login/", fetch_redirect_response=False
        )
        self.assertContains(
            self.client.get("/accounts/login/"), "single sign-on failed"
        )

    def test_callback_with_wrong_state(self):
        with (
            patch.object(KeycloakOIDC, "oidc_config", return_value=OIDC_CONFIG),
            self.assertLogs("tcms.kiwi_auth.sso", level="WARNING"),
        ):
            self.client.post("/login/oidc/")
            response = self.client.get(
                "/complete/oidc/", {"code": "c", "state": "wrong"}
            )
        self.assertRedirects(
            response, "/accounts/login/", fetch_redirect_response=False
        )

    def test_provider_unavailable(self):
        def unreachable(*args, **kwargs):
            raise __import__("requests").ConnectionError("boom")

        with (
            patch(
                "social_core.backends.base.SecureRedirectSession.request", unreachable
            ),
            self.assertLogs("tcms.kiwi_auth.sso", level="WARNING") as logs,
        ):
            response = self.client.post("/login/oidc/")

        self.assertRedirects(
            response, "/accounts/login/", fetch_redirect_response=False
        )
        self.assertNotIn("unit-test-client-secret", "\n".join(logs.output))
        self.assertContains(
            self.client.get("/accounts/login/"),
            "Unable to connect to the login service",
        )

    def test_logout_redirects_to_idp(self):
        self.sso_login(self.claims())
        with patch.object(KeycloakOIDC, "oidc_config", return_value=OIDC_CONFIG):
            response = self.client.post(reverse("tcms-logout"))

        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertTrue(
            response["Location"].startswith(OIDC_CONFIG["end_session_endpoint"])
        )
        query = parse_qs(urlsplit(response["Location"]).query)
        self.assertEqual(query["id_token_hint"], ["raw.id.token"])

    @override_settings(SSO_LOGOUT_FROM_IDP=False)
    def test_logout_without_idp(self):
        self.sso_login(self.claims())
        response = self.client.post(reverse("tcms-logout"))
        self.assertRedirects(
            response, reverse("tcms-login"), fetch_redirect_response=False
        )

    def test_local_logout(self):
        user = UserFactory()
        self.client.force_login(user)
        response = self.client.post(reverse("tcms-logout"))
        self.assertRedirects(
            response, reverse("tcms-login"), fetch_redirect_response=False
        )

    def test_change_password_hidden_for_sso_users(self):
        self.sso_login(self.claims())
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'id="logout_link"')
        self.assertNotContains(response, reverse("admin:password_change"))

        local_user = UserFactory()
        local_user.set_password("local-password-1234")
        local_user.save()
        self.client.force_login(local_user)
        response = self.client.get("/")
        self.assertContains(response, reverse("admin:password_change"))
