# -*- coding: utf-8 -*-

from django.contrib.auth.decorators import permission_required
from django.utils.decorators import method_decorator
from django.utils.translation import gettext_lazy as _
from django.views.generic import DetailView
from django.views.generic.base import TemplateView
from guardian.decorators import permission_required as object_permission_required

from tcms.testcases.models import TestCase

# NOTE: these views only check permissions and load the Angular application,
# which renders the page. See frontend/src/app/cases/ and tcms/ui_api/cases.py


@method_decorator(permission_required("testcases.add_testcase"), name="dispatch")
class NewCaseView(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("New Test Case")}


@method_decorator(permission_required("testcases.view_testcase"), name="dispatch")
class TestCaseSearchView(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Search Test Cases")}


@method_decorator(
    object_permission_required(
        "testcases.view_testcase", (TestCase, "pk", "pk"), accept_global_perms=True
    ),
    name="dispatch",
)
class TestCaseGetView(DetailView):
    model = TestCase
    template_name = "app_shell.html"
    http_method_names = ["get"]

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["page_title"] = f"TC-{self.object.pk}: {self.object.summary}"
        return context


@method_decorator(
    object_permission_required(
        "testcases.change_testcase", (TestCase, "pk", "pk"), accept_global_perms=True
    ),
    name="dispatch",
)
class EditTestCaseView(DetailView):
    model = TestCase
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Edit TestCase")}


@method_decorator(permission_required("testcases.add_testcase"), name="dispatch")
class CloneTestCaseView(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Clone TestCase")}
