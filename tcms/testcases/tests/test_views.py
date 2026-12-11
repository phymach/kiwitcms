# -*- coding: utf-8 -*-
# pylint: disable=too-many-ancestors
import unittest
from http import HTTPStatus

from django.forms import ValidationError
from django.urls import reverse
from guardian.shortcuts import assign_perm

from tcms.testcases.fields import MultipleEmailField
from tcms.testcases.models import TestCase
from tcms.tests import BasePlanCase, user_should_have_perm

# NOTE: saving a TestCase is tested in tcms.ui_api.tests.test_case_form and
# cloning in tcms.ui_api.tests.test_cases


class TestMultipleEmailField(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.field = MultipleEmailField()

    def test_to_python(self):
        value = "zhangsan@localhost"
        pyobj = self.field.to_python(value)
        self.assertEqual(pyobj, [value])

        value = "zhangsan@localhost,,lisi@example.com,"
        pyobj = self.field.to_python(value)
        self.assertEqual(pyobj, ["zhangsan@localhost", "lisi@example.com"])

        for value in ("", None, []):
            pyobj = self.field.to_python(value)
            self.assertEqual(pyobj, [])

    def test_clean(self):
        value = "zhangsan@localhost"
        data = self.field.clean(value)
        self.assertEqual(data, value)

        data = self.field.clean("zhangsan@localhost,lisi@example.com")
        self.assertEqual(data, "zhangsan@localhost,lisi@example.com")

        data = self.field.clean(",zhangsan@localhost, ,lisi@example.com, \n")
        self.assertEqual(data, "zhangsan@localhost,lisi@example.com")

        with self.assertRaises(ValidationError):
            self.field.clean(",zhangsan,zhangsan@localhost, \n,lisi@example.com, ")

        with self.assertRaises(ValidationError):
            self.field.required = True
            self.field.clean("")

        self.field.required = False
        data = self.field.clean("")
        self.assertEqual(data, "")


class TestShellPages(BasePlanCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.urls = {
            "new": (reverse("testcases-new"), "testcases.add_testcase"),
            "edit": (
                reverse("testcases-edit", args=[cls.case_1.pk]),
                "testcases.change_testcase",
            ),
            "get": (
                reverse("testcases-get", args=[cls.case_1.pk]),
                "testcases.view_testcase",
            ),
            "search": (reverse("testcases-search"), "testcases.view_testcase"),
            "clone": (reverse("testcases-clone"), "testcases.add_testcase"),
        }

    def assert_shell(self, name, query=""):
        url, perm = self.urls[name]
        user_should_have_perm(self.tester, perm)
        response = self.client.get(url + query)
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertTemplateUsed(response, "app_shell.html")
        self.assertContains(response, "<app-root></app-root>")
        return response

    def test_show_new_page(self):
        response = self.assert_shell("new")
        self.assertContains(response, "<title>Kiwi TCMS - New Test Case")

    def test_does_not_create_via_post(self):
        user_should_have_perm(self.tester, "testcases.add_testcase")
        count = TestCase.objects.count()

        response = self.client.post(self.urls["new"][0], {"summary": "x"})
        self.assertEqual(response.status_code, HTTPStatus.METHOD_NOT_ALLOWED)
        self.assertEqual(TestCase.objects.count(), count)

    def test_show_edit_page(self):
        response = self.assert_shell("edit")
        self.assertContains(response, "<title>Kiwi TCMS - Edit TestCase")

    def test_does_not_edit_via_post(self):
        user_should_have_perm(self.tester, "testcases.change_testcase")
        summary = self.case_1.summary

        response = self.client.post(self.urls["edit"][0], {"summary": "changed"})
        self.assertEqual(response.status_code, HTTPStatus.METHOD_NOT_ALLOWED)
        self.case_1.refresh_from_db()
        self.assertEqual(self.case_1.summary, summary)

    def test_edit_with_object_permission_only(self):
        assign_perm("testcases.change_testcase", self.tester, self.case_1)

        response = self.client.get(self.urls["edit"][0])
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertTemplateUsed(response, "app_shell.html")

    def test_edit_not_found(self):
        user_should_have_perm(self.tester, "testcases.change_testcase")

        response = self.client.get(reverse("testcases-edit", args=[99999]))
        self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)

    def test_show_detail_page(self):
        self.assert_shell("get")

    def test_get_title(self):
        response = self.assert_shell("get")
        self.assertContains(response, f"<title>Kiwi TCMS - TC-{self.case_1.pk}: ")

    def test_get_with_object_permission_only(self):
        assign_perm("testcases.view_testcase", self.tester, self.case_1)

        response = self.client.get(self.urls["get"][0])
        self.assertEqual(response.status_code, HTTPStatus.OK)

    def test_get_not_found(self):
        user_should_have_perm(self.tester, "testcases.view_testcase")

        response = self.client.get(reverse("testcases-get", args=[99999]))
        self.assertEqual(response.status_code, HTTPStatus.NOT_FOUND)

    def test_show_search_page(self):
        response = self.assert_shell("search")
        self.assertContains(response, "<title>Kiwi TCMS - Search Test Cases")

    def test_show_clone_page(self):
        self.assert_shell("clone")
        self.assert_shell("clone", f"?c={self.case_1.pk}&c={self.case_2.pk}")

    def test_does_not_clone_via_post(self):
        user_should_have_perm(self.tester, "testcases.add_testcase")
        count = TestCase.objects.count()

        response = self.client.post(
            self.urls["clone"][0], {"case": [self.case_1.pk], "plan": [self.plan.pk]}
        )
        self.assertEqual(response.status_code, HTTPStatus.METHOD_NOT_ALLOWED)
        self.assertEqual(TestCase.objects.count(), count)

    def test_without_permission_redirects_to_login(self):
        for url, _perm in self.urls.values():
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertRedirects(response, reverse("tcms-login") + "?next=" + url)
