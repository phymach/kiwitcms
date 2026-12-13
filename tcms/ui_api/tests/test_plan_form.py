import json
from http import HTTPStatus

from django.test import Client
from django.urls import reverse
from guardian.shortcuts import assign_perm
from mock import patch

from tcms.testplans.models import TestPlan
from tcms.tests import LoggedInTestCase, user_should_have_perm
from tcms.tests.factories import (
    PlanTypeFactory,
    ProductFactory,
    TestPlanFactory,
    UserFactory,
    VersionFactory,
)
from tcms.ui_api.plans import NOTIFY_FIELDS


class BaseFormTest(LoggedInTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()

        cls.product = ProductFactory()
        cls.version = VersionFactory(product=cls.product)
        cls.plan_type = PlanTypeFactory()

    def values(self, **kwargs):
        result = {
            "name": "A test plan",
            "product": self.product.pk,
            "product_version": self.version.pk,
            "type": self.plan_type.pk,
            "parent": None,
            "extra_link": "",
            "text": "# Hello",
            "is_active": True,
        }
        result.update(kwargs)  # pylint: disable=objects-update-used
        return result

    def save(self, url, values, notify=None, client=None):
        if notify is None:
            notify = dict.fromkeys(NOTIFY_FIELDS, True)

        return (client or self.client).post(
            url,
            json.dumps({"values": values, "notify": notify}),
            content_type="application/json",
        )


class TestNewPlanForm(BaseFormTest):
    url = reverse("ui-plans-new")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testplans.add_testplan")

    def test_defaults(self):
        data = self.client.get(self.url).json()

        self.assertTrue(data["values"]["is_active"])
        self.assertIsNone(data["values"]["parent"])
        self.assertEqual(data["notify"], dict.fromkeys(NOTIFY_FIELDS, True))

    def test_create(self):
        other_user = UserFactory()
        name = """<b>bold</b> & "quotes" 'single' ① ﬁ"""
        response = self.save(
            self.url,
            self.values(name=name, author=other_user.pk, is_active=False),
            {"auto_to_plan_author": True, "notify_on_case_update": False},
        )
        self.assertEqual(response.status_code, HTTPStatus.OK)

        plan = TestPlan.objects.get(pk=response.json()["id"])
        self.assertEqual(plan.name, name)
        self.assertEqual(plan.author, self.tester)
        self.assertFalse(plan.is_active)
        self.assertIsNone(plan.extra_link)
        self.assertTrue(plan.emailing.auto_to_plan_author)
        self.assertFalse(plan.emailing.auto_to_case_owner)
        self.assertFalse(plan.emailing.notify_on_case_update)

    def test_field_errors(self):
        response = self.save(
            self.url, self.values(name="", extra_link="javascript:alert(1)")
        )
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertEqual(set(response.json()["errors"].keys()), {"name", "extra_link"})

    def test_version_from_another_product(self):
        response = self.save(self.url, self.values(product_version=VersionFactory().pk))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("product_version", response.json()["errors"])

    def test_invalid_values(self):
        for product in ("abc", None, [], {}, 2**70, -1):
            with self.subTest(product=product):
                response = self.save(self.url, self.values(product=product))
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)

    def test_malformed_request(self):
        for body in ("", "not json", "[]", "{}", '{"values": 1, "notify": 1}', b"\xff"):
            with self.subTest(body=body):
                response = self.client.post(
                    self.url, body, content_type="application/json"
                )
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)

    def test_tree_too_deep(self):
        with patch.object(TestPlan, "clean", side_effect=RuntimeError("too deep")):
            response = self.save(self.url, self.values())

        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertEqual(response.json(), {"errors": {"parent": ["too deep"]}})

    def test_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.tester)

        response = self.save(self.url, self.values(), client=client)
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

        token = client.get(reverse("ui-bootstrap")).json()["csrfToken"]
        response = client.post(
            self.url,
            json.dumps({"values": self.values(), "notify": {}}),
            content_type="application/json",
            headers={"x-csrftoken": token},
        )
        self.assertEqual(response.status_code, HTTPStatus.OK)


class TestEditPlanForm(BaseFormTest):
    def setUp(self):
        super().setUp()
        self.plan = TestPlanFactory(
            name="<b>&amp;</b>",
            product=self.product,
            product_version=self.version,
            type=self.plan_type,
        )
        self.url = reverse("ui-plans-edit", args=[self.plan.pk])

    def test_object_permission_is_enough(self):
        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.FORBIDDEN)

        assign_perm("testplans.change_testplan", self.tester, self.plan)
        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.OK)

        other = reverse("ui-plans-edit", args=[TestPlanFactory().pk])
        self.assertEqual(self.client.get(other).status_code, HTTPStatus.FORBIDDEN)

    def test_saving_what_was_loaded_changes_nothing(self):
        user_should_have_perm(self.tester, "testplans.change_testplan")

        data = self.client.get(self.url).json()
        response = self.save(self.url, data["values"], data["notify"])
        self.assertEqual(response.status_code, HTTPStatus.OK)

        author = self.plan.author
        self.plan.refresh_from_db()
        self.assertEqual(self.plan.name, "<b>&amp;</b>")
        self.assertEqual(self.plan.author, author)
        self.assertNotEqual(self.plan.author, self.tester)

    def test_all_fields(self):
        user_should_have_perm(self.tester, "testplans.change_testplan")
        parent = TestPlanFactory()
        values = self.values(
            parent=parent.pk, is_active=False, extra_link="https://example.com"
        )
        notify = dict.fromkeys(NOTIFY_FIELDS, False)

        response = self.save(self.url, values, notify)
        self.assertEqual(response.json(), {"id": self.plan.pk})

        data = self.client.get(self.url).json()
        self.assertEqual(data["values"], values)
        self.assertEqual(data["notify"], notify)
        self.assertEqual(data["parentName"], parent.name)

    def test_cannot_be_its_own_parent(self):
        user_should_have_perm(self.tester, "testplans.change_testplan")
        response = self.save(self.url, self.values(parent=self.plan.pk))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)

    def test_notify_settings_are_saved_before_the_plan(self):
        user_should_have_perm(self.tester, "testplans.change_testplan")
        notify = dict.fromkeys(NOTIFY_FIELDS, False)

        with patch("tcms.testplans.helpers.email.email_plan_update") as send_email:
            self.save(self.url, self.values(), notify)
            send_email.assert_not_called()

            notify["notify_on_plan_update"] = True
            self.save(self.url, self.values(), notify)
            send_email.assert_called_once()

    def test_nothing_is_saved_when_there_are_errors(self):
        user_should_have_perm(self.tester, "testplans.change_testplan")
        notify = dict.fromkeys(NOTIFY_FIELDS, False)

        self.save(self.url, self.values(name=""), notify)

        data = self.client.get(self.url).json()
        self.assertEqual(data["notify"], dict.fromkeys(NOTIFY_FIELDS, True))
        self.assertEqual(data["values"]["name"], "<b>&amp;</b>")
