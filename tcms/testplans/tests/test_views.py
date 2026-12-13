# -*- coding: utf-8 -*-
# pylint: disable=too-many-ancestors

from http import HTTPStatus

from django.urls import reverse
from django.utils.translation import gettext_lazy as _

from tcms.tests import LoggedInTestCase, user_should_have_perm
from tcms.tests.factories import TestPlanFactory

# NOTE: editing a TestPlan is tested in tcms.ui_api.tests.test_plan_form


class EditPlanViewTest(LoggedInTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()

        cls.test_plan = TestPlanFactory()
        cls.url = reverse("plan-edit", args=[cls.test_plan.pk])

    def test_show_testplan_edit_page(self):
        user_should_have_perm(self.tester, perm="testplans.change_testplan")

        response = self.client.get(self.url)
        self.assertContains(response, _("Edit TestPlan"))
        self.assertContains(response, "<app-root></app-root>")

    def test_without_permission_redirects_to_login(self):
        response = self.client.get(self.url)
        self.assertRedirects(response, reverse("tcms-login") + "?next=" + self.url)

    def test_does_not_edit_via_post(self):
        user_should_have_perm(self.tester, perm="testplans.change_testplan")

        response = self.client.post(self.url, {"name": "changed"})
        self.assertEqual(response.status_code, HTTPStatus.METHOD_NOT_ALLOWED)
