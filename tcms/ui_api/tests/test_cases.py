import json
from datetime import timedelta
from http import HTTPStatus

from django.urls import reverse
from guardian.shortcuts import assign_perm

from tcms.core.helpers.comments import add_comment
from tcms.management.models import Priority
from tcms.testcases.models import TestCase
from tcms.tests import BasePlanCase, user_should_have_perm
from tcms.tests.factories import (
    CategoryFactory,
    ComponentFactory,
    LinkReferenceFactory,
    TestCaseFactory,
    TestExecutionFactory,
    TestPlanFactory,
    TestRunFactory,
)

DETAIL_KEYS = {
    "id",
    "summary",
    "html",
    "notes",
    "author",
    "defaultTester",
    "product",
    "category",
    "status",
    "priority",
    "createDate",
    "setupDuration",
    "testingDuration",
    "expectedDuration",
    "isAutomated",
    "script",
    "arguments",
    "requirement",
    "extraLink",
    "executions",
    "attachments",
    "menu",
}


class TestSearchOptions(BasePlanCase):
    url = reverse("ui-cases-search-options")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testcases.view_testcase")

    def test_search_options_without_product(self):
        data = self.client.get(self.url).json()

        self.assertIn({"id": self.product.pk, "name": "Kiwi TCMS"}, data["products"])
        self.assertIn(
            {"id": self.case_status_confirmed.pk, "name": "CONFIRMED"}, data["statuses"]
        )
        self.assertTrue(data["priorities"])
        self.assertEqual(data["categories"], [])
        self.assertEqual(data["components"], [])
        self.assertEqual(data["plans"], [])

    def test_priorities_are_active_only_and_use_value(self):
        inactive = Priority.objects.first()
        inactive.is_active = False
        inactive.save()

        data = self.client.get(self.url).json()
        ids = []
        for priority in data["priorities"]:
            ids.append(priority["id"])
        self.assertNotIn(inactive.pk, ids)

        active = Priority.objects.filter(is_active=True).first()
        self.assertIn({"id": active.pk, "name": active.value}, data["priorities"])

    def test_search_options_for_product(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        category = CategoryFactory(product=self.product)
        component = ComponentFactory(product=self.product)
        child = TestPlanFactory(product=self.product, parent=self.plan)
        other_plan = TestPlanFactory()
        other_category = CategoryFactory()
        other_component = ComponentFactory()

        data = self.client.get(self.url, {"product": self.product.pk}).json()

        self.assertIn({"id": category.pk, "name": category.name}, data["categories"])
        self.assertIn({"id": component.pk, "name": component.name}, data["components"])
        self.assertEqual(
            data["plans"],
            [
                {"id": self.plan.pk, "name": self.plan.name, "parent": None},
                {"id": child.pk, "name": child.name, "parent": self.plan.pk},
            ],
        )

        plan_ids = []
        for plan in data["plans"]:
            plan_ids.append(plan["id"])
        self.assertNotIn(other_plan.pk, plan_ids)
        self.assertNotIn(
            {"id": other_category.pk, "name": other_category.name}, data["categories"]
        )
        self.assertNotIn(
            {"id": other_component.pk, "name": other_component.name},
            data["components"],
        )

    def test_plans_need_permission_to_view_plans(self):
        data = self.client.get(self.url, {"product": self.product.pk}).json()
        self.assertEqual(data["plans"], [])
        self.assertTrue(data["products"])

    def test_invalid_product(self):
        for product in ("abc", "-1", "9" * 30):
            with self.subTest(product=product):
                data = self.client.get(self.url, {"product": product}).json()
                self.assertEqual(data["plans"], [])

    def test_search_options_requires_permission(self):
        self.tester.user_permissions.clear()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

    def test_anonymous_user(self):
        self.client.logout()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.UNAUTHORIZED)


class TestCaseDetail(BasePlanCase):
    def get(self, case=None):
        case = case or self.case
        return self.client.get(reverse("ui-cases-get", args=[case.pk]))

    def test_detail(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        case = TestCaseFactory(
            summary="Summary",
            text="**bold**",
            notes=None,
            script=None,
            arguments="--flag",
            requirement=None,
            extra_link=None,
            setup_duration=timedelta(hours=1),
            testing_duration=timedelta(minutes=1),
            plan=[self.plan],
        )

        response = self.get(case)
        self.assertEqual(response.status_code, HTTPStatus.OK)
        data = response.json()

        self.assertEqual(set(data.keys()), DETAIL_KEYS)
        self.assertEqual(data["id"], case.pk)
        self.assertEqual(data["setupDuration"], 3600)
        self.assertEqual(data["testingDuration"], 60)
        self.assertEqual(data["expectedDuration"], 3660)
        self.assertIn("<strong>bold</strong>", data["html"])
        self.assertEqual(data["notes"], "")
        self.assertEqual(data["script"], "")
        self.assertEqual(data["arguments"], "--flag")
        self.assertEqual(data["requirement"], "")
        self.assertIsNone(data["extraLink"])
        self.assertEqual(
            data["author"], {"id": case.author.pk, "username": case.author.username}
        )
        self.assertEqual(
            data["defaultTester"],
            {"id": case.default_tester.pk, "username": case.default_tester.username},
        )
        self.assertEqual(
            data["product"],
            {"id": case.category.product.pk, "name": case.category.product.name},
        )
        self.assertEqual(data["category"], case.category.name)
        self.assertEqual(
            data["status"],
            {
                "name": case.case_status.name,
                "isConfirmed": case.case_status.is_confirmed,
            },
        )
        self.assertEqual(data["priority"], case.priority.value)
        self.assertEqual(data["executions"], [])
        self.assertEqual(data["attachments"], [])

    def test_detail_durations_are_null(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        case = TestCaseFactory(
            default_tester=None, setup_duration=None, testing_duration=None
        )

        data = self.get(case).json()
        self.assertIsNone(data["setupDuration"])
        self.assertIsNone(data["testingDuration"])
        self.assertEqual(data["expectedDuration"], 0)
        self.assertIsNone(data["defaultTester"])

    def test_detail_groups_executions_by_plan(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        other_plan = TestPlanFactory()
        executions = []
        for plan in (self.plan, other_plan):
            run = TestRunFactory(plan=plan)
            executions.append(TestExecutionFactory(run=run, case=self.case))

        LinkReferenceFactory(execution=executions[0], url="https://example.com/1/")
        LinkReferenceFactory(execution=executions[0], is_defect=False)
        add_comment([executions[0]], "<b>Hello</b>", self.tester)

        data = self.get().json()
        self.assertEqual(len(data["executions"]), 2)

        groups = {}
        for group in data["executions"]:
            groups[group["plan"]["id"]] = group
        self.assertEqual(set(groups.keys()), {self.plan.pk, other_plan.pk})
        self.assertEqual(
            groups[self.plan.pk]["plan"], {"id": self.plan.pk, "name": self.plan.name}
        )

        first = groups[self.plan.pk]["executions"]
        self.assertEqual(len(first), 1)
        execution = first[0]
        self.assertEqual(execution["id"], executions[0].pk)
        self.assertEqual(execution["runId"], executions[0].run_id)
        self.assertEqual(execution["runSummary"], executions[0].run.summary)
        self.assertEqual(
            execution["status"],
            {
                "name": executions[0].status.name,
                "icon": executions[0].status.icon,
                "color": executions[0].status.color,
            },
        )
        self.assertEqual(execution["testedBy"], executions[0].tested_by.username)
        self.assertIsNone(execution["stopDate"])
        self.assertEqual(execution["bugs"], ["https://example.com/1/"])
        self.assertEqual(len(execution["comments"]), 1)
        self.assertEqual(execution["comments"][0]["text"], "<b>Hello</b>")
        self.assertTrue(execution["comments"][0]["date"])

        second = groups[other_plan.pk]["executions"][0]
        self.assertEqual(second["bugs"], [])
        self.assertEqual(second["comments"], [])

    def test_detail_with_object_permission_only(self):
        self.assertEqual(self.get().status_code, HTTPStatus.FORBIDDEN)

        assign_perm("testcases.view_testcase", self.tester, self.case)
        self.assertEqual(self.get().status_code, HTTPStatus.OK)
        self.assertEqual(self.get(self.case_1).status_code, HTTPStatus.FORBIDDEN)

    def menu(self):
        result = []
        for item in self.get().json()["menu"]:
            result.append(item.get("url"))
        return result

    def test_detail_menu_for_viewer(self):
        history = reverse("admin:testcases_testcase_history", args=[self.case.pk])

        user_should_have_perm(self.tester, "testcases.view_testcase")
        self.assertEqual(self.menu(), [history])

    def test_detail_menu_shows_only_what_is_allowed(self):
        edit = reverse("testcases-edit", args=[self.case.pk])
        clone = reverse("testcases-clone") + f"?c={self.case.pk}"
        history = reverse("admin:testcases_testcase_history", args=[self.case.pk])
        permissions = reverse(
            "admin:testcases_testcase_permissions", args=[self.case.pk]
        )
        delete = reverse("admin:testcases_testcase_delete", args=[self.case.pk])

        user_should_have_perm(self.tester, "testcases.view_testcase")
        assign_perm("testcases.change_testcase", self.tester, self.case)
        self.assertEqual(self.menu(), [edit, history])

        user_should_have_perm(self.tester, "testcases.add_testcase")
        self.assertEqual(self.menu(), [edit, clone, history])

        assign_perm("testcases.delete_testcase", self.tester, self.case)
        self.assertEqual(self.menu(), [edit, clone, history, None, delete])

        user_should_have_perm(self.tester, "testcases.change_testcase")
        self.assertEqual(
            self.menu(), [edit, clone, history, None, permissions, None, delete]
        )

    def test_detail_not_found(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        for pk in (999999, 10**30):
            with self.subTest(pk=pk):
                response = self.client.get(reverse("ui-cases-get", args=[pk]))
                self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)
                self.assertIn("error", response.json())

    def test_strings_are_not_escaped_but_markdown_is_sanitized(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")
        case = TestCaseFactory(
            summary="<b>&\"'", text="**bold** <script>alert(1)</script>"
        )

        data = self.get(case).json()
        self.assertEqual(data["summary"], "<b>&\"'")
        self.assertIn("<strong>bold</strong>", data["html"])
        self.assertNotIn("<script", data["html"])


class TestCloneData(BasePlanCase):
    url = reverse("ui-cases-clone")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testcases.add_testcase")

    def test_clone_data(self):
        other_plan = TestPlanFactory()
        first = TestCaseFactory(plan=[self.plan])
        second = TestCaseFactory(plan=[other_plan, self.plan])
        TestCaseFactory(plan=[TestPlanFactory()])

        data = self.client.get(self.url, {"c": [second.pk, first.pk]}).json()

        self.assertEqual(
            data["cases"],
            [
                {"id": first.pk, "summary": first.summary},
                {"id": second.pk, "summary": second.summary},
            ],
        )
        self.assertEqual(
            data["plans"],
            [
                {"id": self.plan.pk, "name": self.plan.name},
                {"id": other_plan.pk, "name": other_plan.name},
            ],
        )

    def test_clone_ignores_invalid_ids(self):
        first = TestCaseFactory(plan=[self.plan])

        response = self.client.get(
            self.url, {"c": ["abc", "999999999", "-1", "9" * 30, first.pk]}
        )
        self.assertEqual(response.status_code, HTTPStatus.OK)
        data = response.json()
        self.assertEqual(data["cases"], [{"id": first.pk, "summary": first.summary}])

    def test_clone_without_valid_cases(self):
        for params in ({}, {"c": "abc"}):
            with self.subTest(params=params):
                response = self.client.get(self.url, params)
                self.assertEqual(response.status_code, HTTPStatus.OK)
                self.assertEqual(response.json(), {"cases": [], "plans": []})


class TestCloneCases(BasePlanCase):
    url = reverse("ui-cases-clone")

    def setUp(self):
        super().setUp()
        user_should_have_perm(self.tester, "testcases.add_testcase")

    def post(self, body):
        return self.client.post(
            self.url,
            body if isinstance(body, str) else json.dumps(body),
            content_type="application/json",
        )

    def test_clone_requires_permission(self):
        self.tester.user_permissions.clear()

        response = self.client.get(self.url, {"c": self.case.pk})
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)
        response = self.post({"case": [self.case.pk], "plan": []})
        self.assertEqual(response.status_code, HTTPStatus.FORBIDDEN)

    def test_clone_one_case(self):
        before = set(TestCase.objects.values_list("pk", flat=True))

        response = self.post({"case": [self.case.pk], "plan": [self.plan.pk]})
        self.assertEqual(response.status_code, HTTPStatus.OK)

        new_case = TestCase.objects.exclude(pk__in=before).get()
        data = response.json()
        self.assertEqual(data["url"], reverse("testcases-edit", args=[new_case.pk]))
        self.assertEqual(data["message"], "")
        self.assertEqual(new_case.summary, self.case.summary)
        self.assertEqual(new_case.author, self.tester)
        self.assertFalse(new_case.case_status.is_confirmed)
        self.assertIn(new_case, self.plan.cases.all())

    def test_clone_one_case_without_plan(self):
        response = self.post({"case": [self.case.pk]})
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertEqual(TestCase.objects.filter(summary=self.case.summary).count(), 2)

    def test_clone_many_cases_one_plan(self):
        count = TestCase.objects.count()

        response = self.post(
            {"case": [self.case_1.pk, self.case_2.pk], "plan": [self.plan.pk]}
        )
        self.assertEqual(response.status_code, HTTPStatus.OK)

        data = response.json()
        self.assertEqual(data["url"], reverse("test_plan_url", args=[self.plan.pk]))
        self.assertEqual(data["message"], "")
        self.assertEqual(TestCase.objects.count(), count + 2)

    def test_clone_many_cases_many_plans(self):
        other_plan = TestPlanFactory()
        first = TestCaseFactory(plan=[self.plan, other_plan])
        second = TestCaseFactory(plan=[self.plan, other_plan])

        response = self.post(
            {"case": [first.pk, second.pk], "plan": [self.plan.pk, other_plan.pk]}
        )
        self.assertEqual(response.status_code, HTTPStatus.OK)

        data = response.json()
        self.assertEqual(data["url"], reverse("plans-search"))
        self.assertTrue(data["message"])
        self.assertEqual(other_plan.cases.count(), 4)

    def test_clone_requires_a_case(self):
        count = TestCase.objects.count()

        response = self.post({"case": [], "plan": []})
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("case", response.json()["errors"])
        self.assertEqual(TestCase.objects.count(), count)

    def test_clone_unknown_case(self):
        response = self.post({"case": [999999999]})
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("case", response.json()["errors"])

    def test_clone_plan_of_another_case(self):
        response = self.post({"case": [self.case.pk], "plan": [TestPlanFactory().pk]})
        self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
        self.assertIn("plan", response.json()["errors"])

    def test_clone_invalid_body(self):
        bodies = (
            "",
            "not json",
            "[]",
            "{}",
            {"case": self.case.pk},
            {"case": "1"},
            {"case": {"a": 1}},
            {"case": ["a"]},
            {"case": [[1]]},
            {"case": [True]},
            {"case": [1.5]},
            {"case": [self.case.pk], "plan": "1"},
            {"case": [self.case.pk], "plan": [{"a": 1}]},
            {"case": [self.case.pk], "plan": ["x"]},
            {"case": [10**30]},
        )
        for body in bodies:
            with self.subTest(body=body):
                response = self.post(body)
                self.assertEqual(response.status_code, HTTPStatus.BAD_REQUEST)
                self.assertIn("errors", response.json())
