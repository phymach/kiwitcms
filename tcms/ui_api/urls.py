from django.urls import re_path
from django.views.i18n import JSONCatalog

from tcms.ui_api import attachments, bootstrap, cases, plans

urlpatterns = [
    re_path(r"^bootstrap/$", bootstrap.BootstrapView.as_view(), name="ui-bootstrap"),
    re_path(r"^i18n/$", JSONCatalog.as_view(domain="django"), name="ui-i18n"),
    re_path(
        r"^plans/search-options/$",
        plans.SearchOptionsView.as_view(),
        name="ui-plans-search-options",
    ),
    re_path(r"^plans/form/$", plans.NewPlanFormView.as_view(), name="ui-plans-new"),
    re_path(
        r"^plans/(?P<pk>\d+)/$", plans.PlanDetailView.as_view(), name="ui-plans-get"
    ),
    re_path(
        r"^plans/(?P<pk>\d+)/form/$",
        plans.EditPlanFormView.as_view(),
        name="ui-plans-edit",
    ),
    re_path(
        r"^plans/(?P<pk>\d+)/clone/$",
        plans.ClonePlanView.as_view(),
        name="ui-plans-clone",
    ),
    re_path(
        r"^cases/search-options/$",
        cases.SearchOptionsView.as_view(),
        name="ui-cases-search-options",
    ),
    re_path(r"^cases/form/$", cases.NewCaseFormView.as_view(), name="ui-cases-new"),
    re_path(r"^cases/clone/$", cases.CloneCaseView.as_view(), name="ui-cases-clone"),
    re_path(
        r"^cases/(?P<pk>\d+)/$", cases.CaseDetailView.as_view(), name="ui-cases-get"
    ),
    re_path(
        r"^cases/(?P<pk>\d+)/form/$",
        cases.EditCaseFormView.as_view(),
        name="ui-cases-edit",
    ),
    re_path(
        r"^attachments/(?P<pk>\d+)/delete/$",
        attachments.DeleteAttachmentView.as_view(),
        name="ui-attachments-delete",
    ),
]
