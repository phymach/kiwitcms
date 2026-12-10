from django.urls import reverse
from django.utils.translation import gettext_lazy as _

from tcms.tests import PermissionsTestCase

# NOTE: creating a TestPlan is tested in tcms.ui_api.tests.test_plan_form


class TestNewTestPlanViewPermissions(
    PermissionsTestCase
):  # pylint: disable=too-many-ancestors
    permission_label = "testplans.add_testplan"
    http_method_names = ["get"]
    url = reverse("plans-new")

    def verify_get_with_permission(self):
        response = self.client.get(self.url)

        self.assertContains(response, _("Create new TestPlan"))
        self.assertContains(response, "<app-root></app-root>")
