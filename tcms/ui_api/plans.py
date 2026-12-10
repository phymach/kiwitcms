from attachments.models import Attachment
from django.db import transaction
from django.forms.models import modelform_factory
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.translation import gettext as _

from tcms.core.templatetags.extra_filters import markdown2html
from tcms.management.models import Priority, Product, Version
from tcms.testcases.models import TestCaseStatus
from tcms.testplans.forms import NewPlanForm
from tcms.testplans.models import PlanType, TestPlan, TestPlanEmailSettings
from tcms.testruns.models import TestRun
from tcms.ui_api.attachments import can_delete
from tcms.ui_api.base import JsonView, has_permission, require_permission
from tcms.ui_api.bootstrap import to_local_iso
from tcms.ui_api.menu import serialize_menu

NOTIFY_FIELDS = (
    "auto_to_plan_author",
    "auto_to_case_owner",
    "auto_to_case_default_tester",
    "notify_on_plan_update",
    "notify_on_case_update",
)

# the fields which can be edited, note that author isn't one of them
PLAN_FIELDS = (
    "name",
    "product",
    "product_version",
    "type",
    "parent",
    "extra_link",
    "text",
    "is_active",
)

# the largest PK which every supported database is able to handle
MAX_PK = 2**31 - 1

NotifyForm = modelform_factory(  # pylint: disable=invalid-name
    TestPlanEmailSettings, fields=NOTIFY_FIELDS
)


def to_pk(value):
    """
    Returns a value which is always safe to use in a query. -1 never matches.
    """
    try:
        value = int(value)
    except (TypeError, ValueError, OverflowError):
        return -1
    return value if 0 < value <= MAX_PK else -1


def options(queryset, label="name"):
    result = []
    for pk, name in queryset.values_list("pk", label):
        result.append({"id": pk, "name": name})
    return result


def get_plan(pk):
    return get_object_or_404(TestPlan, pk=to_pk(pk))


class SearchOptionsView(JsonView):
    http_method_names = ["get"]
    permission = "testplans.view_testplan"

    @staticmethod
    def get(request):
        versions = []
        if request.GET.get("product"):
            versions = options(
                Version.objects.filter(product_id=to_pk(request.GET["product"])),
                "value",
            )

        return JsonResponse(
            {
                "products": options(Product.objects.all()),
                "types": options(PlanType.objects.all()),
                "versions": versions,
            }
        )


class PlanDetailView(JsonView):
    http_method_names = ["get"]

    def get(self, request, pk):
        plan = get_plan(pk)
        require_permission(request.user, "testplans.view_testplan", plan)

        active_runs = []
        for run in TestRun.objects.filter(plan=plan, stop_date__isnull=True).order_by(
            "-id"
        )[:5]:
            active_runs.append({"id": run.pk, "summary": str(run)})

        statuses = []
        for status in TestCaseStatus.objects.all():
            statuses.append(
                {
                    "id": status.pk,
                    "name": status.name,
                    "isConfirmed": status.is_confirmed,
                }
            )

        priorities = []
        for priority in Priority.objects.filter(is_active=True):
            priorities.append({"id": priority.pk, "value": priority.value})

        return JsonResponse(
            {
                "id": plan.pk,
                "name": plan.name,
                "html": markdown2html(plan.text),
                "isActive": plan.is_active,
                "createDate": to_local_iso(plan.create_date),
                "extraLink": plan.extra_link,
                "author": {"id": plan.author_id, "username": plan.author.username},
                "product": {"id": plan.product_id, "name": plan.product.name},
                "version": plan.product_version.value,
                "type": plan.type.name,
                "tree": self.tree(plan),
                "activeRuns": active_runs,
                "attachments": self.attachments(request.user, plan),
                "caseStatuses": statuses,
                "priorities": priorities,
                "menu": self.menu(request.user, plan),
            }
        )

    @staticmethod
    def tree(plan):
        nodes = list(plan.tree_as_list())
        if len(nodes) == 1:
            return []

        result = []
        for node in nodes:
            result.append(
                {
                    "id": node.pk,
                    "name": node.name,
                    "parentId": node.parent_id,
                    "depth": node.tree_depth,
                }
            )
        return result

    @staticmethod
    def attachments(user, plan):
        result = []
        for attachment in Attachment.objects.attachments_for_object(
            plan
        ).select_related("creator"):
            result.append(
                {
                    "id": attachment.pk,
                    "filename": attachment.filename,
                    "url": attachment.attachment_file.url,
                    "owner": {
                        "id": attachment.creator_id,
                        "username": attachment.creator.username,
                    },
                    "created": to_local_iso(attachment.created),
                    "canDelete": can_delete(user, attachment),
                }
            )
        return result

    @staticmethod
    def menu(user, plan):
        """
        Only what this user is allowed to do with this plan.
        """
        items = []
        if has_permission(user, "testplans.change_testplan", plan):
            items.append((_("Edit"), reverse("plan-edit", args=[plan.pk])))

        # cloning doesn't respect object permissions
        if user.has_perm("testplans.add_testplan"):
            clone_url = reverse("plans-clone", args=[plan.pk])
            items.append((_("Clone"), clone_url))
            items.append((_("Deep clone"), clone_url + "?tree=1"))

        items.append(
            (_("History"), reverse("admin:testplans_testplan_history", args=[plan.pk]))
        )

        # the admin page which manages the object permissions
        # doesn't respect the object permissions
        if user.has_perm("testplans.change_testplan"):
            items.append(("-", "-"))
            items.append(
                (
                    _("Object permissions"),
                    reverse("admin:testplans_testplan_permissions", args=[plan.pk]),
                )
            )

        if has_permission(user, "testplans.delete_testplan", plan):
            items.append(("-", "-"))
            items.append(
                (
                    _("Delete"),
                    reverse("admin:testplans_testplan_delete", args=[plan.pk]),
                )
            )

        return serialize_menu(items)


class PlanFormView(JsonView):
    """
    The New and Edit pages don't use RPC because it escapes and normalizes
    strings, and saving these again would silently modify the TestPlan!
    """

    http_method_names = ["get", "post"]

    @staticmethod
    def form_response(values, parent, notify):
        return JsonResponse(
            {
                "values": values,
                "parentName": parent.name if parent else None,
                "notify": notify,
                "products": options(Product.objects.all()),
                "versions": options(
                    Version.objects.filter(product_id=to_pk(values["product"])),
                    "value",
                ),
                "types": options(PlanType.objects.all()),
            }
        )

    def save(self, request, plan, author):
        body = self.json_body(request) or {}
        values = body.get("values")
        notify = body.get("notify")
        if not isinstance(values, dict) or not isinstance(notify, dict):
            return self.form_errors({"__all__": [_("Invalid request")]})

        data = {}
        for field in PLAN_FIELDS:
            data[field] = values.get(field)
        # never trust the browser for this one
        data["author"] = author.pk

        form = NewPlanForm(data, instance=plan, request=request)
        form.populate(product_id=to_pk(data["product"]))

        try:
            with transaction.atomic():
                return self._save(form, notify)
        except RuntimeError as error:
            # see TestPlan.clean()
            return self.form_errors({"parent": [str(error)]})

    def _save(self, form, notify):
        errors = {}
        for a_form in (form, NotifyForm(notify)):
            for field, messages in a_form.errors.items():
                errors[field] = list(messages)
        if errors:
            return self.form_errors(errors)

        if form.instance.pk is None:
            plan = form.save()
            self._save_notify(plan, notify)
        else:
            # saving the plan sends an email, which depends on
            # the notification settings so these must be up to date
            self._save_notify(form.instance, notify)
            plan = form.save()

        return JsonResponse({"id": plan.pk})

    @staticmethod
    def _save_notify(plan, notify):
        email_settings, _created = TestPlanEmailSettings.objects.get_or_create(
            plan=plan
        )
        NotifyForm(notify, instance=email_settings).save()


class NewPlanFormView(PlanFormView):
    permission = "testplans.add_testplan"

    def get(self, request):
        product = Product.objects.first()
        version = Version.objects.filter(product=product).first() if product else None
        plan_type = PlanType.objects.first()

        return self.form_response(
            {
                "name": "",
                "product": product.pk if product else None,
                "product_version": version.pk if version else None,
                "type": plan_type.pk if plan_type else None,
                "parent": None,
                "extra_link": "",
                "text": "",
                "is_active": True,
            },
            None,
            dict.fromkeys(NOTIFY_FIELDS, True),
        )

    def post(self, request):
        return self.save(request, None, request.user)


class EditPlanFormView(PlanFormView):
    def get_plan(self, pk):
        plan = get_plan(pk)
        require_permission(self.request.user, "testplans.change_testplan", plan)
        return plan

    def get(self, request, pk):
        plan = self.get_plan(pk)

        email_settings = (
            TestPlanEmailSettings.objects.filter(plan=plan).first()
            or TestPlanEmailSettings()
        )
        notify = {}
        for field in NOTIFY_FIELDS:
            notify[field] = getattr(email_settings, field)

        return self.form_response(
            {
                "name": plan.name,
                "product": plan.product_id,
                "product_version": plan.product_version_id,
                "type": plan.type_id,
                "parent": plan.parent_id,
                "extra_link": plan.extra_link or "",
                "text": plan.text,
                "is_active": plan.is_active,
            },
            plan.parent,
            notify,
        )

    def post(self, request, pk):
        plan = self.get_plan(pk)
        return self.save(request, plan, plan.author)


class ClonePlanView(JsonView):
    """
    The TestPlans which will be cloned. The TestPlan from the URL and the
    additional ones listed via the ``?p=`` query string arguments, or the whole
    sub-tree rooted at the TestPlan from the URL, in depth first order, when
    ``?tree=1`` is given.

    The actual cloning is performed by the ``TestPlan.clone()`` RPC method!
    """

    http_method_names = ["get"]
    permission = "testplans.add_testplan"

    def get(self, request, pk):
        is_tree = request.GET.get("tree") in ("1", "true", "on", "yes")
        objects = self.get_clone_objects(get_plan(pk), is_tree)

        rows = []
        path = []
        for index, plan in enumerate(objects):
            if is_tree:
                self.augment_with_tree_prefix(plan, path, objects, index)

            rows.append(
                {
                    "id": plan.pk,
                    "name": plan.name,
                    "treePrefix": plan.tree_prefix if is_tree else "",
                    "parentId": plan.parent_id,
                    "cloneName": plan.make_cloned_name(),
                    "product": plan.product_id,
                    "version": plan.product_version_id,
                }
            )

        versions = {}
        for version in Version.objects.all():
            versions.setdefault(version.product_id, []).append(
                {"id": version.pk, "name": version.value}
            )

        return JsonResponse(
            {
                "isTree": is_tree,
                "rows": rows,
                "products": options(Product.objects.all()),
                "versions": versions,
            }
        )

    def get_clone_objects(self, plan, is_tree):
        if is_tree:
            # so that every row appears after its parent
            tree_root = TestPlan.objects.with_tree_fields().get(pk=plan.pk)
            return list(tree_root.descendants(include_self=True))

        # Duplicates are not a problem and invalid values
        # are ignored b/c they can never be cloned!
        pks = [plan.pk]
        for plan_id in self.request.GET.getlist("p"):
            pks.append(to_pk(plan_id))

        return list(TestPlan.objects.filter(pk__in=pks).order_by("pk"))

    @staticmethod
    def augment_with_tree_prefix(plan, path, objects, index):
        plan.is_last_child = True
        for sibling in objects[index + 1 :]:
            if sibling.tree_depth < plan.tree_depth:
                break
            if sibling.tree_depth == plan.tree_depth:
                plan.is_last_child = False
                break

        # objects[0] is the root of the sub-tree being cloned
        depth = plan.tree_depth - objects[0].tree_depth
        del path[depth:]

        plan.tree_prefix = ""
        for level in range(1, depth):
            if path[level].is_last_child:
                plan.tree_prefix += "   "
            else:
                plan.tree_prefix += "│  "
        if depth:
            plan.tree_prefix += "└─ " if plan.is_last_child else "├─ "

        path.append(plan)
