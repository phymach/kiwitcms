import json
from datetime import timedelta
from http import HTTPStatus

from django.test import Client
from django.urls import reverse
from guardian.shortcuts import assign_perm
from mock import patch

from tcms.management.models import Priority, Product
from tcms.signals import NEW_TEST_CASE_SIGNAL
from tcms.testcases.models import (
    Template,
    TestCase,
    TestCaseEmailSettings,
    TestCaseStatus,
)
from tcms.tests import LoggedInTestCase, user_should_have_perm
from tcms.tests.factories import (
    CategoryFactory,
    ProductFactory,
    TestCaseFactory,
    TestPlanFactory,
    UserFactory,
)
from tcms.ui_api.cases import CASE_FIELDS, NOTIFY_FIELDS

SPECIAL = "<b>&\"'"


class BaseFormTest(LoggedInTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()

        cls.product = ProductFactory()
        cls.category = CategoryFactory(product=cls.product)
        cls.status = TestCaseStatus.objects.order_by("pk").first()
        cls.priority = Priority.objects.filter(is_active=True).order_by("pk").first()

    def values(self, **kwargs):
        result = {
            "summary": "A test case",
            "default_tester": "",
            "product": self.product.pk,
            "category": self.category.pk,
            "case_status": self.status.pk,
            "priority": self.priority.pk,
            "is_automated": False,
            "setup_duration": None,
            "testing_duration": None,
            "text": "# Steps",
            "script": "",
            "arguments": "",
            "requirement": "",
            "extra_link": "",
            "notes": "",
        }
        result.update(kwargs)  # pylint: disable=objects-update-used
        return result

    def save(self, url, values, notify=None, from_plan=None, client=None):
        if notify is None:
            notify = dict.fromkeys(NOTIFY_FIELDS, True)
            notify["cc_list"] = ""

        return (client or self.client).post(
            url,
            json.dumps({"values": values, "notify": notify, "fromPlan": from_plan}),
            content_type="application/json",
        )


class TestNewCaseForm(BaseFormTest):
    url = reverse("ui-cases-new")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testcases.add_testcase")

    def test_case_fields(self):
        self.assertEqual(len(CASE_FIELDS), 15)
        self.assertEqual(set(self.values().keys()), set(CASE_FIELDS))

    def test_defaults(self):
        template = Template.objects.create(name="A template", text="Steps")
        first_product = Product.objects.order_by("pk").first()
        CategoryFactory(product=first_product)
        first_category = first_product.category.order_by("pk").first()

        data = self.client.get(self.url).json()

        values = data["values"]
        self.assertEqual(values["product"], first_product.pk)
        self.assertEqual(values["category"], first_category.pk)
        self.assertEqual(values["case_status"], self.status.pk)
        self.assertEqual(values["priority"], self.priority.pk)
        self.assertEqual(values["summary"], "")
        self.assertEqual(values["default_tester"], "")
        self.assertFalse(values["is_automated"])
        self.assertIsNone(values["setup_duration"])
        self.assertIsNone(values["testing_duration"])
        self.assertEqual(set(values.keys()), set(CASE_FIELDS))

        expected = dict.fromkeys(NOTIFY_FIELDS, True)
        expected["cc_list"] = ""
        self.assertEqual(data["notify"], expected)

        self.assertIn(
            {"id": template.pk, "name": "A template", "text": "Steps"},
            data["templates"],
        )
        self.assertIsNone(data["fromPlan"])
        self.assertIn(
            {"id": first_category.pk, "name": first_category.name}, data["categories"]
        )
        self.assertIn(
            {"id": self.status.pk, "name": self.status.name}, data["statuses"]
        )
        self.assertIn(
            {"id": self.priority.pk, "name": self.priority.value}, data["priorities"]
        )
        self.assertIn(
            {"id": first_product.pk, "name": first_product.name}, data["products"]
        )

    def test_defaults_from_plan(self):
        plan = TestPlanFactory(product=self.product)

        data = self.client.get(self.url, {"from_plan": plan.pk}).json()

        self.assertEqual(data["values"]["product"], self.product.pk)
        first_category = self.product.category.order_by("pk").first()
        self.assertEqual(data["values"]["category"], first_category.pk)
        self.assertEqual(data["fromPlan"], {"id": plan.pk, "name": plan.name})

    def test_defaults_unknown_plan(self):
        for plan in ("999999", "abc", "9" * 30):
            with self.subTest(plan=plan):
                response = self.client.get(self.url, {"from_plan": plan})
                self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)

    def test_defaults_without_products(self):
        Product.objects.all().delete()

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.OK)
        data = response.json()
        self.assertIsNone(data["values"]["product"])
        self.assertIsNone(data["values"]["category"])
        self.assertEqual(data["products"], [])
        self.assertEqual(data["categories"], [])


class TestCreateCase(BaseFormTest):
    url = reverse("ui-cases-new")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testcases.add_testcase")

    def test_create(self):
        with patch.object(NEW_TEST_CASE_SIGNAL, "send") as send:
            response = self.save(self.url, self.values(summary=SPECIAL))

        self.assertEqual(response.status_code, HTTPStatus.OK)
        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertEqual(case.summary, SPECIAL)
        self.assertEqual(case.author, self.tester)
        self.assertEqual(case.category, self.category)
        self.assertEqual(case.text, "# Steps")
        self.assertIsNone(case.default_tester)
        self.assertFalse(case.script)
        self.assertIsNone(case.extra_link)
        send.assert_called_once()
        self.assertEqual(send.call_args.kwargs["instance"], case)

    def test_create_sends_notification_email(self):
        notify = dict.fromkeys(NOTIFY_FIELDS, True)
        notify["cc_list"] = "info@example.com"

        default_tester = UserFactory()
        with patch("tcms.core.utils.mailto.send_mail") as send_mail:
            response = self.save(
                self.url,
                self.values(default_tester=default_tester.username),
                notify,
            )

        case = TestCase.objects.get(pk=response.json()["id"])
        send_mail.assert_called_once()
        args = send_mail.call_args.args
        self.assertIn(f"NEW: TestCase #{case.pk} - {case.summary}", args[0])
        self.assertIn(f"Test case {case.pk} has been created.", args[1])
        # the author made the last change so isn't notified, the CC list comes last
        self.assertEqual(args[3], [default_tester.email, "info@example.com"])

    def test_create_ignores_author_from_browser(self):
        other = UserFactory()
        response = self.save(self.url, self.values(author=other.pk))

        self.assertEqual(response.status_code, HTTPStatus.OK)
        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertEqual(case.author, self.tester)

    def test_create_from_plan(self):
        plan = TestPlanFactory(product=self.product)

        response = self.save(self.url, self.values(), from_plan=plan.pk)
        self.assertEqual(response.status_code, HTTPStatus.OK)

        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertIn(case, plan.cases.all())

    def test_create_from_unknown_plan(self):
        count = TestCase.objects.count()

        response = self.save(self.url, self.values(), from_plan=999999)
        self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)
        self.assertEqual(TestCase.objects.count(), count)

    def test_create_stores_durations(self):
        response = self.save(
            self.url, self.values(setup_duration=3600, testing_duration=None)
        )
        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertEqual(case.setup_duration, timedelta(hours=1))
        self.assertIsNone(case.testing_duration)

    def test_create_stores_default_tester(self):
        response = self.save(self.url, self.values(default_tester=self.tester.username))
        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertEqual(case.default_tester, self.tester)

    def test_create_stores_notify(self):
        notify = dict.fromkeys(NOTIFY_FIELDS, False)
        notify["cc_list"] = "a@example.com, b@example.com"

        response = self.save(self.url, self.values(), notify)
        self.assertEqual(response.status_code, HTTPStatus.OK)

        case = TestCase.objects.get(pk=response.json()["id"])
        email_settings = TestCaseEmailSettings.objects.get(case=case)
        for field in NOTIFY_FIELDS:
            self.assertFalse(getattr(email_settings, field), field)
        self.assertEqual(email_settings.cc_list, "a@example.com,b@example.com")

        user_should_have_perm(self.tester, "testcases.change_testcase")
        data = self.client.get(reverse("ui-cases-edit", args=[case.pk])).json()
        expected = dict.fromkeys(NOTIFY_FIELDS, False)
        expected["cc_list"] = "a@example.com,b@example.com"
        self.assertEqual(data["notify"], expected)

    def test_create_stores_empty_cc_list(self):
        notify = dict.fromkeys(NOTIFY_FIELDS, True)
        notify["cc_list"] = ""

        response = self.save(self.url, self.values(), notify)
        case = TestCase.objects.get(pk=response.json()["id"])
        self.assertEqual(case.email_settings.cc_list, "")

    def test_invalid_cc_list(self):
        count = TestCase.objects.count()
        notify = dict.fromkeys(NOTIFY_FIELDS, True)
        notify["cc_list"] = "not-an-email"

        with patch.object(NEW_TEST_CASE_SIGNAL, "send") as send:
            response = self.save(self.url, self.values(), notify)

        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("cc_list", response.json()["errors"])
        self.assertEqual(TestCase.objects.count(), count)
        send.assert_not_called()

    def test_required_fields(self):
        response = self.save(self.url, self.values(summary=""))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("summary", response.json()["errors"])

    def test_errors_of_both_forms_are_merged(self):
        notify = {"cc_list": "nope"}
        response = self.save(self.url, self.values(summary=""), notify)
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertEqual(set(response.json()["errors"].keys()), {"summary", "cc_list"})

    def test_unknown_default_tester(self):
        response = self.save(self.url, self.values(default_tester="nobody-like-this"))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("default_tester", response.json()["errors"])

    def test_ambiguous_default_tester_is_a_field_error(self):
        UserFactory(email="same@example.com")
        UserFactory(email="same@example.com")

        response = self.save(self.url, self.values(default_tester="same@example.com"))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("default_tester", response.json()["errors"])

    def test_blank_default_tester_is_empty(self):
        for blank in ("   ", "\t"):
            with self.subTest(blank=blank):
                UserFactory(email="")
                UserFactory(email="")
                response = self.save(self.url, self.values(default_tester=blank))
                self.assertEqual(response.status_code, HTTPStatus.OK, response.content)
                case = TestCase.objects.get(pk=response.json()["id"])
                self.assertIsNone(case.default_tester)

    def test_category_of_another_product(self):
        response = self.save(self.url, self.values(category=CategoryFactory().pk))
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("category", response.json()["errors"])

    def test_invalid_values(self):
        count = TestCase.objects.count()
        bad = {
            "summary": [{}, [], ["a"], 1, True],
            "product": ["abc", [], {}, 2**70, -1, True, 1.5],
            "category": ["abc", [], {}, 2**70, -1, True, 1.5],
            "case_status": ["abc", [], {}, 2**70, -1, True],
            "priority": ["abc", [], {}, 2**70, -1, True],
            "default_tester": [[], {}, 1.5, True],
            "is_automated": ["yes", [], {}, 1],
            "setup_duration": ["abc", [], {}, True, 10**30, -(10**30), 1e300, "x" * 50],
            "text": [[], {}, 1],
            "script": [[], {}, 1],
            "arguments": [[], {}, 1],
            "requirement": [[], {}, 1],
            "extra_link": [[], {}, 1, "javascript:alert(1)"],
            "notes": [[], {}, 1],
        }
        for field, items in bad.items():
            for item in items:
                with self.subTest(field=field, value=item):
                    response = self.save(self.url, self.values(**{field: item}))
                    self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                    self.assertIn(field, response.json()["errors"])
        self.assertEqual(TestCase.objects.count(), count)

    def test_invalid_notify_and_plan(self):
        bad_notify = (
            {"cc_list": []},
            {"cc_list": {}},
            {"cc_list": 1},
            {"cc_list": ["a@example.com"]},
            {"auto_to_case_author": "yes"},
            {"auto_to_case_author": []},
            {"auto_to_case_author": {}},
        )
        for notify in bad_notify:
            with self.subTest(notify=notify):
                response = self.save(self.url, self.values(), notify)
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)

        for plan in ("abc", [], {}, True, 1.5):
            with self.subTest(plan=plan):
                response = self.save(self.url, self.values(), from_plan=plan)
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                self.assertIn("fromPlan", response.json()["errors"])

    def test_malformed_body(self):
        bodies = (
            "",
            "not json",
            "[]",
            "1",
            "{}",
            '{"values": 1, "notify": 1}',
            '{"values": {}, "notify": []}',
            '{"values": [], "notify": {}}',
            b"\xff",
        )
        for body in bodies:
            with self.subTest(body=body):
                response = self.client.post(
                    self.url, body, content_type="application/json"
                )
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                self.assertIn("__all__", response.json()["errors"])

    def test_create_requires_permission(self):
        self.tester.user_permissions.clear()

        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.FORBIDDEN)
        response = self.save(self.url, self.values())
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

    def test_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.tester)

        response = self.save(self.url, self.values(), client=client)
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)


class TestEditCaseForm(BaseFormTest):
    def setUp(self):
        super().setUp()
        self.case = TestCaseFactory(
            summary=SPECIAL,
            notes=SPECIAL,
            category=self.category,
            case_status=self.status,
            priority=self.priority,
            script=None,
            requirement=None,
            extra_link=None,
            arguments=None,
            setup_duration=timedelta(seconds=90),
            testing_duration=None,
        )
        self.url = reverse("ui-cases-edit", args=[self.case.pk])
        user_should_have_perm(self.tester, "testcases.change_testcase")

    def test_edit_returns_username(self):
        data = self.client.get(self.url).json()

        values = data["values"]
        self.assertEqual(values["default_tester"], self.case.default_tester.username)
        self.assertEqual(values["product"], self.product.pk)
        self.assertEqual(values["category"], self.category.pk)
        for field in ("script", "arguments", "requirement", "extra_link"):
            self.assertEqual(values[field], "", field)
        self.assertEqual(values["setup_duration"], 90)
        self.assertIsNone(values["testing_duration"])
        self.assertEqual(data["templates"], [])
        self.assertIsNone(data["fromPlan"])

        expected = dict.fromkeys(NOTIFY_FIELDS, True)
        expected["cc_list"] = ""
        self.assertEqual(data["notify"], expected)

    def test_numeric_username_roundtrip(self):
        for username in ("1", "10023"):
            with self.subTest(username=username):
                tester = UserFactory(username=username)
                self.case.default_tester = tester
                self.case.save()

                data = self.client.get(self.url).json()
                self.assertEqual(data["values"]["default_tester"], username)
                response = self.save(self.url, data["values"], data["notify"])

                self.assertEqual(response.status_code, HTTPStatus.OK, response.content)
                self.case.refresh_from_db()
                self.assertEqual(self.case.default_tester, tester)

    def test_edit_without_default_tester(self):
        self.case.default_tester = None
        self.case.save()

        data = self.client.get(self.url).json()
        self.assertEqual(data["values"]["default_tester"], "")

    def test_edit(self):
        author = self.case.author
        other = UserFactory()
        category = CategoryFactory(product=self.product)

        values = self.values(
            summary="Updated",
            category=category.pk,
            default_tester=other.username,
            is_automated=True,
            setup_duration=None,
            testing_duration=120,
            extra_link="https://example.com",
            author=self.tester.pk,
        )
        response = self.save(self.url, values)
        self.assertEqual(response.json(), {"id": self.case.pk})

        self.case.refresh_from_db()
        self.assertEqual(self.case.summary, "Updated")
        self.assertEqual(self.case.author, author)
        self.assertNotEqual(self.case.author, self.tester)
        self.assertEqual(self.case.category, category)
        self.assertEqual(self.case.default_tester, other)
        self.assertTrue(self.case.is_automated)
        self.assertIsNone(self.case.setup_duration)
        self.assertEqual(self.case.testing_duration, timedelta(minutes=2))
        self.assertEqual(self.case.extra_link, "https://example.com")

    def test_edit_does_not_send_new_case_signal(self):
        with patch.object(NEW_TEST_CASE_SIGNAL, "send") as send:
            response = self.save(self.url, self.values())
        self.assertEqual(response.status_code, HTTPStatus.OK)
        send.assert_not_called()

    def test_edit_saves_notify_before_case(self):
        notify = dict.fromkeys(NOTIFY_FIELDS, False)
        notify["cc_list"] = ""

        with patch("tcms.testcases.helpers.email.email_case_update") as send_email:
            self.save(self.url, self.values(), notify)
            send_email.assert_not_called()

            notify["notify_on_case_update"] = True
            self.save(self.url, self.values(), notify)
            send_email.assert_called_once()

    def test_nothing_is_saved_when_there_are_errors(self):
        notify = dict.fromkeys(NOTIFY_FIELDS, False)
        notify["cc_list"] = ""

        response = self.save(self.url, self.values(summary=""), notify)
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)

        data = self.client.get(self.url).json()
        self.assertEqual(data["values"]["summary"], SPECIAL)
        expected = dict.fromkeys(NOTIFY_FIELDS, True)
        expected["cc_list"] = ""
        self.assertEqual(data["notify"], expected)

    def test_edit_with_object_permission_only(self):
        self.tester.user_permissions.clear()
        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.FORBIDDEN)

        assign_perm("testcases.change_testcase", self.tester, self.case)
        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.OK)
        response = self.save(self.url, self.values())
        self.assertEqual(response.status_code, HTTPStatus.OK)

        other = reverse("ui-cases-edit", args=[TestCaseFactory().pk])
        self.assertEqual(self.client.get(other).status_code, HTTPStatus.FORBIDDEN)

    def test_edit_requires_permission(self):
        self.tester.user_permissions.clear()

        self.assertEqual(self.client.get(self.url).status_code, HTTPStatus.FORBIDDEN)
        response = self.save(self.url, self.values())
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

    def test_edit_missing_case(self):
        for pk in (999999, 10**30):
            with self.subTest(pk=pk):
                url = reverse("ui-cases-edit", args=[pk])
                self.assertEqual(self.client.get(url).status_code, HTTPStatus.NOT_FOUND)
                response = self.save(url, self.values())
                self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)

    def test_special_characters_roundtrip(self):
        data = self.client.get(self.url).json()
        self.assertEqual(data["values"]["summary"], SPECIAL)
        self.assertEqual(data["values"]["notes"], SPECIAL)

        response = self.save(self.url, data["values"], data["notify"])
        self.assertEqual(response.status_code, HTTPStatus.OK)

        self.case.refresh_from_db()
        self.assertEqual(self.case.summary, SPECIAL)
        self.assertEqual(self.case.notes, SPECIAL)
        self.assertEqual(self.case.setup_duration, timedelta(seconds=90))
        self.assertFalse(self.case.script)
        self.assertIsNone(self.case.extra_link)

    def test_malformed_body(self):
        for body in ("", "not json", "[]", "{}"):
            with self.subTest(body=body):
                response = self.client.post(
                    self.url, body, content_type="application/json"
                )
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                self.assertIn("__all__", response.json()["errors"])
