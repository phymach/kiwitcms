# -*- coding: utf-8 -*-

from django.contrib.auth.decorators import permission_required
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.utils.translation import gettext_lazy as _
from django.views.generic import DetailView
from django.views.generic.base import TemplateView
from guardian.decorators import permission_required as object_permission_required

from tcms.testplans.models import TestPlan

# NOTE: these views only check permissions and load the Angular application,
# which renders the page. See frontend/src/app/plans/ and tcms/ui_api/plans.py


@method_decorator(permission_required("testplans.add_testplan"), name="dispatch")
class NewTestPlanView(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Create new TestPlan")}


@method_decorator(
    object_permission_required(
        "testplans.change_testplan", (TestPlan, "pk", "pk"), accept_global_perms=True
    ),
    name="dispatch",
)
class Edit(DetailView):
    model = TestPlan
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Edit TestPlan")}


@method_decorator(permission_required("testplans.view_testplan"), name="dispatch")
class SearchTestPlanView(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Search Test Plans")}


@method_decorator(
    object_permission_required(
        "testplans.view_testplan", (TestPlan, "pk", "pk"), accept_global_perms=True
    ),
    name="dispatch",
)
class TestPlanGetView(DetailView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    model = TestPlan

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context["page_title"] = f"TP-{self.object.pk}: {self.object.name}"
        return context


@method_decorator(permission_required("testplans.add_testplan"), name="dispatch")
class Clone(TemplateView):
    template_name = "app_shell.html"
    http_method_names = ["get"]
    extra_context = {"page_title": _("Clone TestPlan")}

    def get(self, request, *args, **kwargs):
        get_object_or_404(TestPlan, pk=self.kwargs["pk"])
        return super().get(request, *args, **kwargs)
