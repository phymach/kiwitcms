# pylint: disable=attribute-defined-outside-init
"""
Acceptance tests for stage 1 of the Angular front-end (docs/requirements.md,
section 5). They look at the Django side of the AC-* items: the shell pages,
permissions (global and object level), the /ui-api/ contract and the pages
which are not rendered by Angular.
"""

import json
from http import HTTPStatus

from django.urls import reverse
from guardian.shortcuts import assign_perm

from tcms.testplans.models import TestPlan, TestPlanEmailSettings
from tcms.tests import BasePlanCase, user_should_have_perm
from tcms.tests.factories import PlanTypeFactory, TestPlanFactory, UserFactory
from tcms.ui_api.plans import NOTIFY_FIELDS


def post_json(client, url, payload):
    return client.post(url, json.dumps(payload), content_type="application/json")


class TestShellPages(BasePlanCase):
    """AC-2, AC-3, AC-4: the Django views which load the Angular application."""

    def urls(self):
        pk = self.plan.pk
        return {
            "plans-search": reverse("plans-search"),
            "plans-new": reverse("plans-new"),
            "test_plan_url": reverse("test_plan_url", args=[pk]),
            "test_plan_url_slug": f"/plan/{pk}/a-slug",
            "plan-edit": reverse("plan-edit", args=[pk]),
            "plans-clone": reverse("plans-clone", args=[pk]),
        }

    def test_url_layout_is_unchanged(self):
        pk = self.plan.pk
        self.assertEqual(reverse("plans-search"), "/plan/search/")
        self.assertEqual(reverse("plans-new"), "/plan/new/")
        self.assertEqual(reverse("plan-edit", args=[pk]), f"/plan/{pk}/edit/")
        self.assertEqual(reverse("plans-clone", args=[pk]), f"/plan/{pk}/clone/")
        self.assertEqual(reverse("test_plan_url", args=[pk]), f"/plan/{pk}/")

    def test_anonymous_is_sent_to_login_and_back(self):
        self.client.logout()
        for name, url in self.urls().items():
            with self.subTest(name=name):
                response = self.client.get(url + "?p=1&tree=1")
                self.assertEqual(response.status_code, HTTPStatus.FOUND)
                self.assertTrue(response.url.startswith("/accounts/login/?next="))
                self.assertIn(url.replace("/", "%2F"), response.url.replace("/", "%2F"))

    def test_without_permission_is_not_served(self):
        for name, url in self.urls().items():
            with self.subTest(name=name):
                response = self.client.get(url)
                self.assertNotEqual(response.status_code, HTTPStatus.OK)

    def test_with_permissions_the_shell_is_served(self):
        for perm in ("view", "add", "change"):
            user_should_have_perm(self.tester, f"testplans.{perm}_testplan")

        for name, url in self.urls().items():
            with self.subTest(name=name):
                response = self.client.get(url + "?p=2&tree=1")
                self.assertEqual(response.status_code, HTTPStatus.OK)
                self.assertContains(response, "<app-root>")
                self.assertContains(response, '<base href="/">', html=False)

    def test_shell_has_no_jquery_and_no_inline_script(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        response = self.client.get(reverse("plans-search"))
        content = response.content.decode()
        self.assertNotIn("bundle.js", content)
        self.assertNotIn("jquery", content.lower())
        self.assertNotRegex(content, r"<script(?![^>]*\bsrc=)[^>]*>")
        self.assertNotRegex(content, r"\son\w+\s*=")

    def test_title_of_plan_page(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        response = self.client.get(f"/plan/{self.plan.pk}/")
        self.assertContains(response, f"TP-{self.plan.pk}: ")

    def test_missing_plan_is_404(self):
        for perm in ("view", "add", "change"):
            user_should_have_perm(self.tester, f"testplans.{perm}_testplan")
        for url in ("/plan/999999/", "/plan/999999/edit/", "/plan/999999/clone/"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, HTTPStatus.NOT_FOUND)

    def test_shell_pages_accept_only_get(self):
        for perm in ("view", "add", "change"):
            user_should_have_perm(self.tester, f"testplans.{perm}_testplan")
        for name, url in self.urls().items():
            with self.subTest(name=name):
                self.assertEqual(
                    self.client.post(url).status_code, HTTPStatus.METHOD_NOT_ALLOWED
                )

    def test_object_level_view_permission_opens_only_that_plan(self):
        other = TestPlanFactory(author=self.tester)
        user = UserFactory()
        user.set_password("password")
        user.save()
        assign_perm("testplans.view_testplan", user, self.plan)
        self.client.logout()
        self.client.login(username=user.username, password="password")

        self.assertEqual(
            self.client.get(f"/plan/{self.plan.pk}/").status_code, HTTPStatus.OK
        )
        self.assertNotEqual(
            self.client.get(f"/plan/{other.pk}/").status_code, HTTPStatus.OK
        )
        # no global permission => search is not available
        self.assertNotEqual(
            self.client.get(reverse("plans-search")).status_code, HTTPStatus.OK
        )
        # the API agrees
        self.assertEqual(
            self.client.get(reverse("ui-plans-get", args=[self.plan.pk])).status_code,
            HTTPStatus.OK,
        )
        self.assertEqual(
            self.client.get(reverse("ui-plans-get", args=[other.pk])).status_code,
            HTTPStatus.FORBIDDEN,
        )
        # view permission is not enough to edit
        self.assertEqual(
            self.client.get(reverse("ui-plans-edit", args=[self.plan.pk])).status_code,
            HTTPStatus.FORBIDDEN,
        )

    def test_object_level_change_permission_opens_the_editor(self):
        user = UserFactory()
        user.set_password("password")
        user.save()
        assign_perm("testplans.change_testplan", user, self.plan)
        self.client.logout()
        self.client.login(username=user.username, password="password")

        self.assertEqual(
            self.client.get(f"/plan/{self.plan.pk}/edit/").status_code, HTTPStatus.OK
        )
        self.assertEqual(
            self.client.get(reverse("ui-plans-edit", args=[self.plan.pk])).status_code,
            HTTPStatus.OK,
        )
        response = post_json(
            self.client,
            reverse("ui-plans-edit", args=[self.plan.pk]),
            {"values": self.values(), "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
        )
        self.assertEqual(response.status_code, HTTPStatus.OK, response.content)

    def values(self, **kwargs):
        result = {
            "name": self.plan.name,
            "product": self.product.pk,
            "product_version": self.version.pk,
            "type": self.plan.type.pk,
            "parent": None,
            "extra_link": "",
            "text": "text",
            "is_active": True,
        }
        result.update(kwargs)  # pylint: disable=objects-update-used
        return result


class TestReadOnlyUser(BasePlanCase):
    """AC-4: somebody who has only view_testplan can't change anything."""

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testplans.view_testplan")

    def test_every_write_endpoint_is_forbidden(self):
        pk = self.plan.pk
        empty = {"values": {}, "notify": {}}
        calls = [
            ("get", reverse("ui-plans-new"), None),
            ("post", reverse("ui-plans-new"), empty),
            ("get", reverse("ui-plans-edit", args=[pk]), None),
            ("post", reverse("ui-plans-edit", args=[pk]), empty),
            ("get", reverse("ui-plans-clone", args=[pk]), None),
            ("post", reverse("ui-attachments-delete", args=[1]), {}),
        ]
        for method, url, payload in calls:
            with self.subTest(method=method, url=url):
                if method == "get":
                    response = self.client.get(url)
                else:
                    response = post_json(self.client, url, payload)
                self.assertIn(
                    response.status_code, (HTTPStatus.FORBIDDEN, HTTPStatus.NOT_FOUND)
                )
        self.assertEqual(TestPlan.objects.filter(pk=pk).count(), 1)

    def test_menu_of_the_plan_has_only_history(self):
        data = self.client.get(reverse("ui-plans-get", args=[self.plan.pk])).json()
        labels = [item["label"] for item in data["menu"]]
        self.assertEqual(len(labels), 1, labels)
        self.assertFalse([url for url in labels if "Edit" in url or "Delete" in url])

    def test_new_plan_post_creates_nothing(self):
        before = TestPlan.objects.count()
        post_json(
            self.client,
            reverse("ui-plans-new"),
            {"values": {"name": "x"}, "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
        )
        self.assertEqual(TestPlan.objects.count(), before)


class TestFormContract(BasePlanCase):
    """AC-9 and AC-14 at the API level."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.plan_type = PlanTypeFactory()

    def setUp(self):
        super().setUp()
        for perm in ("view", "add", "change"):
            user_should_have_perm(self.tester, f"testplans.{perm}_testplan")

    def values(self, **kwargs):
        result = {
            "name": "contract",
            "product": self.product.pk,
            "product_version": self.version.pk,
            "type": self.plan_type.pk,
            "parent": None,
            "extra_link": "",
            "text": "text",
            "is_active": True,
        }
        result.update(kwargs)  # pylint: disable=objects-update-used
        return result

    def create(self, notify=None, **values):
        if notify is None:
            notify = dict.fromkeys(NOTIFY_FIELDS, True)
        return post_json(
            self.client,
            reverse("ui-plans-new"),
            {"values": self.values(**values), "notify": notify},
        )

    def test_every_notify_flag_is_saved_and_read_back_on_its_own(self):
        for flag in NOTIFY_FIELDS:
            with self.subTest(flag=flag):
                notify = {name: name == flag for name in NOTIFY_FIELDS}
                plan_id = self.create(notify=notify).json()["id"]

                stored = TestPlanEmailSettings.objects.get(plan_id=plan_id)
                for name in NOTIFY_FIELDS:
                    self.assertEqual(getattr(stored, name), name == flag, name)

                data = self.client.get(reverse("ui-plans-edit", args=[plan_id])).json()
                self.assertEqual(data["notify"], notify)

                # and the other way around
                inverse = {name: name != flag for name in NOTIFY_FIELDS}
                url = reverse("ui-plans-edit", args=[plan_id])
                post_json(
                    self.client, url, {"values": self.values(), "notify": inverse}
                )
                self.assertEqual(self.client.get(url).json()["notify"], inverse)

    def test_is_active_false_survives_create_and_edit(self):
        plan_id = self.create(is_active=False).json()["id"]
        self.assertFalse(TestPlan.objects.get(pk=plan_id).is_active)
        url = reverse("ui-plans-edit", args=[plan_id])
        self.assertFalse(self.client.get(url).json()["values"]["is_active"])

        post_json(
            self.client,
            url,
            {
                "values": self.values(is_active=False, name="renamed"),
                "notify": dict.fromkeys(NOTIFY_FIELDS, True),
            },
        )
        plan = TestPlan.objects.get(pk=plan_id)
        self.assertEqual((plan.name, plan.is_active), ("renamed", False))

        post_json(
            self.client,
            url,
            {
                "values": self.values(is_active=True, name="renamed"),
                "notify": dict.fromkeys(NOTIFY_FIELDS, True),
            },
        )
        self.assertTrue(TestPlan.objects.get(pk=plan_id).is_active)

    def test_author_is_never_taken_from_the_browser(self):
        other = UserFactory()
        values = self.values()
        values["author"] = other.pk
        plan_id = post_json(
            self.client,
            reverse("ui-plans-new"),
            {"values": values, "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
        ).json()["id"]
        self.assertEqual(TestPlan.objects.get(pk=plan_id).author, self.tester)

        values["author"] = other.pk
        post_json(
            self.client,
            reverse("ui-plans-edit", args=[plan_id]),
            {"values": values, "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
        )
        self.assertEqual(TestPlan.objects.get(pk=plan_id).author, self.tester)

    def test_field_errors_are_keyed_by_field(self):
        response = self.create(name="", extra_link="not a url")
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        errors = response.json()["errors"]
        self.assertIn("name", errors)
        self.assertIn("extra_link", errors)
        self.assertTrue(all(isinstance(v, list) and v for v in errors.values()))

    def test_dangerous_url_schemes_are_rejected(self):
        for link in ("javascript:alert(1)", "data:text/html,x", "vbscript:x"):
            with self.subTest(link=link):
                self.assertEqual(
                    self.create(extra_link=link).status_code, HTTPStatus.BAD_REQUEST
                )

    def test_missing_required_fields(self):
        for field in ("name", "product", "product_version", "type"):
            with self.subTest(field=field):
                values = self.values()
                values.pop(field)
                response = post_json(
                    self.client,
                    reverse("ui-plans-new"),
                    {"values": values, "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
                )
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                self.assertIn(field, response.json()["errors"])

    def test_special_characters_are_stored_and_returned_verbatim(self):
        name = "<b>&\"' &amp; &lt;script&gt; ü 測試"
        text = '<script>alert(1)</script> & "q" \' <img src=x onerror=alert(1)>'
        plan_id = self.create(name=name, text=text).json()["id"]

        plan = TestPlan.objects.get(pk=plan_id)
        self.assertEqual(plan.name, name)
        self.assertEqual(plan.text, text)

        data = self.client.get(reverse("ui-plans-edit", args=[plan_id])).json()
        self.assertEqual(data["values"]["name"], name)
        self.assertEqual(data["values"]["text"], text)

        # saving what was loaded changes nothing
        post_json(
            self.client,
            reverse("ui-plans-edit", args=[plan_id]),
            {"values": data["values"], "notify": data["notify"]},
        )
        plan.refresh_from_db()
        self.assertEqual((plan.name, plan.text), (name, text))

        # the detail endpoint returns the raw name and sanitized HTML
        detail = self.client.get(reverse("ui-plans-get", args=[plan_id])).json()
        self.assertEqual(detail["name"], name)
        self.assertNotIn("<script", detail["html"])
        self.assertNotRegex(detail["html"], r"<[^>]+\sonerror")

    def test_name_with_html_is_not_rewritten_by_the_rpc_layer(self):
        """The reason why forms don't use RPC, see docs/design.md."""
        plan_id = self.create(name="ｆｕｌｌ <b>").json()["id"]
        data = self.client.get(reverse("ui-plans-edit", args=[plan_id])).json()
        self.assertEqual(data["values"]["name"], "ｆｕｌｌ <b>")

    def test_responses_are_not_cacheable_and_are_json(self):
        response = self.client.get(reverse("ui-plans-new"))
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertTrue(response.headers["Content-Type"].startswith("application/json"))

    def test_post_requires_csrf_token(self):
        from django.test import Client  # pylint: disable=import-outside-toplevel

        client = Client(enforce_csrf_checks=True)
        client.login(username=self.tester.username, password="password")
        response = post_json(
            client,
            reverse("ui-plans-new"),
            {"values": self.values(), "notify": dict.fromkeys(NOTIFY_FIELDS, True)},
        )
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

    def test_tree_is_returned_for_a_plan_with_children(self):
        child = TestPlanFactory(parent=self.plan, author=self.tester)
        data = self.client.get(reverse("ui-plans-get", args=[child.pk])).json()
        self.assertEqual(
            [(n["id"], n["parentId"], n["depth"]) for n in data["tree"]],
            [(self.plan.pk, None, 0), (child.pk, self.plan.pk, 1)],
        )


class TestOtherPagesAreNotAffected(BasePlanCase):
    """AC-17 and the rest of FR-18: pages based on base.html still work."""

    def test_legacy_pages_still_use_base_html(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        user_should_have_perm(self.tester, "testruns.view_testrun")
        user_should_have_perm(self.tester, "bugs.view_bug")
        for url in ("/", "/bugs/search/", "/runs/search/", "/accounts/login/"):
            with self.subTest(url=url):
                response = self.client.get(url, follow=True)
                self.assertEqual(response.status_code, HTTPStatus.OK)
                self.assertContains(response, "bundle.js")
                self.assertNotContains(response, "<app-root>")

    def test_fake_plugin_page_which_extends_base_html(self):
        response = self.client.get("/a_fake_plugin/example/")
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertContains(response, "An example view of Telemetry plugin")
        self.assertContains(response, "bundle.js")
        self.assertNotContains(response, "<app-root>")

    def test_plugin_menu_is_part_of_the_bootstrap_menu(self):
        data = self.client.get(reverse("ui-bootstrap")).json()
        labels = []
        stack = list(data["menu"])
        while stack:
            item = stack.pop()
            labels.append(item["label"])
            stack.extend(item.get("children", []))

        self.assertIn("Fake Telemetry plugin", labels)
        self.assertIn("Fake Plugin sub-menu", labels)
        self.assertIn("3rd level menu", labels)
