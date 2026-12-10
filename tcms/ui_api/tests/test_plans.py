from http import HTTPStatus

from attachments.models import Attachment
from django.urls import reverse
from django.utils import timezone
from guardian.shortcuts import assign_perm

from tcms.tests import BasePlanCase, user_should_have_perm
from tcms.tests.factories import TestPlanFactory, TestRunFactory, UserFactory


class TestAccess(BasePlanCase):
    def urls(self):
        pk = self.plan.pk
        return [
            reverse("ui-plans-search-options"),
            reverse("ui-plans-get", args=[pk]),
            reverse("ui-plans-new"),
            reverse("ui-plans-edit", args=[pk]),
            reverse("ui-plans-clone", args=[pk]),
        ]

    def test_anonymous_user(self):
        self.client.logout()
        for url in self.urls():
            with self.subTest(url=url):
                self.assertEqual(
                    self.client.get(url).status_code, HTTPStatus.UNAUTHORIZED
                )

    def test_without_permissions(self):
        for url in self.urls():
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, HTTPStatus.FORBIDDEN)

    def test_missing_plan(self):
        for perm in ("view_testplan", "add_testplan", "change_testplan"):
            user_should_have_perm(self.tester, f"testplans.{perm}")

        for name in ("ui-plans-get", "ui-plans-edit", "ui-plans-clone"):
            for pk in (999999, 10**30):
                with self.subTest(name=name, pk=pk):
                    response = self.client.get(reverse(name, args=[pk]))
                    self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)
                    self.assertIn("error", response.json())


class TestSearchOptions(BasePlanCase):
    def test_versions_depend_on_product(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        url = reverse("ui-plans-search-options")

        data = self.client.get(url).json()
        self.assertIn({"id": self.product.pk, "name": "Kiwi TCMS"}, data["products"])
        self.assertEqual(data["versions"], [])

        data = self.client.get(url, {"product": self.product.pk}).json()
        self.assertIn({"id": self.version.pk, "name": "0.1"}, data["versions"])

        data = self.client.get(url, {"product": "abc"}).json()
        self.assertEqual(data["versions"], [])


class TestPlanDetail(BasePlanCase):
    def get(self, plan=None):
        plan = plan or self.plan
        return self.client.get(reverse("ui-plans-get", args=[plan.pk]))

    def test_object_permission_is_enough(self):
        assign_perm("testplans.view_testplan", self.tester, self.plan)

        self.assertEqual(self.get().status_code, HTTPStatus.OK)
        self.assertEqual(self.get(TestPlanFactory()).status_code, HTTPStatus.FORBIDDEN)

    def test_strings_are_not_escaped_but_markdown_is_sanitized(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        plan = TestPlanFactory(
            name="<b>&\"'", text="**bold** <script>alert(1)</script>"
        )

        data = self.get(plan).json()
        self.assertEqual(data["name"], "<b>&\"'")
        self.assertIn("<strong>bold</strong>", data["html"])
        self.assertNotIn("<script>", data["html"])
        self.assertEqual(data["tree"], [])

    def test_tree(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        child = TestPlanFactory(parent=self.plan)

        expected = [
            {
                "id": self.plan.pk,
                "name": self.plan.name,
                "parentId": None,
                "depth": 0,
            },
            {
                "id": child.pk,
                "name": child.name,
                "parentId": self.plan.pk,
                "depth": 1,
            },
        ]
        self.assertEqual(self.get().json()["tree"], expected)
        self.assertEqual(self.get(child).json()["tree"], expected)

    def test_active_runs(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        runs = []
        for _i in range(6):
            runs.append(TestRunFactory(plan=self.plan, stop_date=None))
        TestRunFactory(plan=self.plan, stop_date=timezone.now())

        expected = []
        for run in reversed(runs[1:]):
            expected.append({"id": run.pk, "summary": run.summary})
        self.assertEqual(self.get().json()["activeRuns"], expected)

    def menu(self):
        result = []
        for item in self.get().json()["menu"]:
            result.append(item.get("url"))
        return result

    def test_menu_shows_only_what_is_allowed(self):
        edit = reverse("plan-edit", args=[self.plan.pk])
        clone = reverse("plans-clone", args=[self.plan.pk])
        history = reverse("admin:testplans_testplan_history", args=[self.plan.pk])
        delete = reverse("admin:testplans_testplan_delete", args=[self.plan.pk])

        user_should_have_perm(self.tester, "testplans.view_testplan")
        self.assertEqual(self.menu(), [history])

        assign_perm("testplans.change_testplan", self.tester, self.plan)
        self.assertEqual(self.menu(), [edit, history])

        user_should_have_perm(self.tester, "testplans.add_testplan")
        user_should_have_perm(self.tester, "testplans.delete_testplan")
        self.assertEqual(
            self.menu(), [edit, clone, clone + "?tree=1", history, None, delete]
        )


class TestClone(BasePlanCase):
    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testplans.add_testplan")

    def get(self, **params):
        url = reverse("ui-plans-clone", args=[self.plan.pk])
        return self.client.get(url, params).json()

    @staticmethod
    def ids(data):
        result = []
        for row in data["rows"]:
            result.append(row["id"])
        return result

    def test_one_plan(self):
        data = self.get()
        self.assertFalse(data["isTree"])
        self.assertEqual(
            data["rows"],
            [
                {
                    "id": self.plan.pk,
                    "name": self.plan.name,
                    "treePrefix": "",
                    "parentId": None,
                    "cloneName": self.plan.make_cloned_name(),
                    "product": self.product.pk,
                    "version": self.version.pk,
                }
            ],
        )
        self.assertIn(
            {"id": self.version.pk, "name": "0.1"},
            data["versions"][str(self.product.pk)],
        )

    def test_several_plans(self):
        second = TestPlanFactory()
        third = TestPlanFactory()

        data = self.get(p=[second.pk, third.pk])
        self.assertEqual(self.ids(data), [self.plan.pk, second.pk, third.pk])

    def test_duplicate_and_invalid_ids_are_ignored(self):
        data = self.get(p=[self.plan.pk, "not-a-number", "-1", "9" * 30])
        self.assertEqual(self.ids(data), [self.plan.pk])

    def test_tree(self):
        child_1 = TestPlanFactory(parent=self.plan)
        child_2 = TestPlanFactory(parent=self.plan)
        grandchild = TestPlanFactory(parent=child_1)

        data = self.get(tree=1)
        self.assertTrue(data["isTree"])
        # in depth first order
        self.assertEqual(
            self.ids(data), [self.plan.pk, child_1.pk, grandchild.pk, child_2.pk]
        )

        prefixes = []
        for row in data["rows"]:
            prefixes.append(row["treePrefix"])
        self.assertEqual(
            prefixes,
            ["", "├─ ", "│  └─ ", "└─ "],
        )


class TestDeleteAttachment(BasePlanCase):
    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "attachments.add_attachment")
        self.attach_file_to("testplans.TestPlan", self.plan)
        self.attachment = Attachment.objects.attachments_for_object(self.plan).first()
        self.url = reverse("ui-attachments-delete", args=[self.attachment.pk])

    def exists(self):
        return Attachment.objects.filter(pk=self.attachment.pk).exists()

    def test_without_permission(self):
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)
        self.assertTrue(self.exists())

    def test_own_attachment(self):
        user_should_have_perm(self.tester, "attachments.delete_attachment")

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.METHOD_NOT_ALLOWED)

        response = self.client.post(self.url)
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertFalse(self.exists())

        response = self.client.post(self.url)
        self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)

    def test_attachment_of_somebody_else(self):
        self.attachment.creator = UserFactory()
        self.attachment.save()

        user_should_have_perm(self.tester, "attachments.delete_attachment")
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

        user_should_have_perm(self.tester, "attachments.delete_foreign_attachments")
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, HTTPStatus.OK)
