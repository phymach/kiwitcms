from django.db import transaction
from django.forms.models import modelform_factory
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.translation import gettext as _

from tcms.core.helpers.comments import get_comments
from tcms.core.templatetags.extra_filters import markdown2html
from tcms.management.models import Component, Priority, Product
from tcms.signals import NEW_TEST_CASE_SIGNAL
from tcms.testcases.forms import CaseNotifyForm, CloneCaseForm, TestCaseForm
from tcms.testcases.models import (
    Category,
    Template,
    TestCase,
    TestCaseEmailSettings,
    TestCaseStatus,
)
from tcms.testplans.models import TestPlan
from tcms.ui_api.attachments import serialize_attachments
from tcms.ui_api.base import (
    JsonView,
    has_permission,
    options,
    require_permission,
    to_pk,
)
from tcms.ui_api.bootstrap import to_local_iso
from tcms.ui_api.menu import serialize_menu
from tcms.ui_api.plans import get_plan

# the fields which can be edited, note that author isn't one of them
CASE_FIELDS = (
    "summary",
    "default_tester",
    "product",
    "category",
    "case_status",
    "priority",
    "is_automated",
    "setup_duration",
    "testing_duration",
    "text",
    "script",
    "arguments",
    "requirement",
    "extra_link",
    "notes",
)
NOTIFY_FIELDS = (
    "notify_on_case_update",
    "notify_on_case_delete",
    "auto_to_case_author",
    "auto_to_case_tester",
    "auto_to_run_manager",
    "auto_to_run_tester",
    "auto_to_execution_assignee",
)

STRING_FIELDS = (
    "summary",
    "default_tester",
    "text",
    "script",
    "arguments",
    "requirement",
    "extra_link",
    "notes",
)
PK_FIELDS = ("product", "category", "case_status", "priority")
DURATION_FIELDS = ("setup_duration", "testing_duration")

# about 300 years, much more than anybody needs and far from what can overflow
MAX_SECONDS = 10**10

# CaseNotifyForm on its own requires ``case`` and also edits fields
# which are not meant to be set by the browser
NotifyForm = modelform_factory(  # pylint: disable=invalid-name
    TestCaseEmailSettings, form=CaseNotifyForm, fields=NOTIFY_FIELDS + ("cc_list",)
)


def get_case(pk, queryset=TestCase.objects):
    return get_object_or_404(queryset, pk=to_pk(pk))


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def seconds(duration):
    """
    ``None`` stays ``None``.
    """
    if duration is None:
        return None
    return int(duration.total_seconds())


def type_errors(values, notify, from_plan):
    """
    JSON can contain anything. Reports every value which is not what the
    forms expect, so that the forms are only given values they can handle.
    """
    errors = {}

    def check(field, is_valid, value):
        if value is not None and not is_valid(value):
            errors[field] = [_("Invalid value")]

    for field in STRING_FIELDS:
        check(field, lambda value: isinstance(value, str), values.get(field))
    for field in PK_FIELDS:
        check(field, is_int, values.get(field))
    for field in DURATION_FIELDS:
        check(
            field,
            lambda value: is_int(value) and 0 <= value <= MAX_SECONDS,
            values.get(field),
        )
    check(
        "is_automated",
        lambda value: isinstance(value, bool),
        values.get("is_automated"),
    )

    for field in NOTIFY_FIELDS:
        check(field, lambda value: isinstance(value, bool), notify.get(field))
    check("cc_list", lambda value: isinstance(value, str), notify.get("cc_list"))

    check("fromPlan", is_int, from_plan)
    return errors


def case_data(values, author):
    data = {}
    for field in CASE_FIELDS:
        data[field] = values.get(field)
    for field in PK_FIELDS:
        if data[field] is not None:
            data[field] = to_pk(data[field])
    # never trust the browser for this one
    data["author"] = author.pk
    return data


def default_tester_errors(form):
    """
    ``UserField`` takes digits for a primary key and e-mail addresses are not
    unique so the value is made unambiguous before the form sees it.
    The form is given the primary key of the user whose username is exactly
    this value. Whitespace is empty. Anything else is left for the field,
    unless it would find more than one user.

    :return: errors of the field, empty when the form can validate it
    """
    value = form.data["default_tester"]
    if value is None:
        return {}

    value = value.strip()
    form.data["default_tester"] = value
    if not value:
        return {}

    queryset = form.fields["default_tester"].queryset
    user = queryset.filter(username=value).first()
    if user:
        form.data["default_tester"] = user.pk
    elif not value.isdigit() and queryset.filter(email=value).count() > 1:
        return {
            "default_tester": [
                _("More than one user has this e-mail address, use the username")
            ]
        }
    return {}


def form_errors_of(*forms):
    """
    The errors of all the forms in one object.
    """
    errors = {}
    for a_form in forms:
        for field, messages in a_form.errors.items():
            errors[field] = list(messages)
    return errors


class SearchOptionsView(JsonView):
    http_method_names = ["get"]
    permission = "testcases.view_testcase"

    @staticmethod
    def get(request):
        categories = []
        components = []
        plans = []
        if request.GET.get("product"):
            product_id = to_pk(request.GET["product"])
            categories = options(Category.objects.filter(product_id=product_id))
            components = options(Component.objects.filter(product_id=product_id))
            # the legacy page used RPC, which requires this permission
            if request.user.has_perm("testplans.view_testplan"):
                for plan in TestPlan.objects.filter(product_id=product_id).order_by(
                    "pk"
                ):
                    plans.append(
                        {"id": plan.pk, "name": plan.name, "parent": plan.parent_id}
                    )

        return JsonResponse(
            {
                "products": options(Product.objects.all()),
                "priorities": options(Priority.objects.filter(is_active=True), "value"),
                "statuses": options(TestCaseStatus.objects.all()),
                "categories": categories,
                "components": components,
                "plans": plans,
            }
        )


class CaseDetailView(JsonView):
    http_method_names = ["get"]

    def get(self, request, pk):
        case = get_case(
            pk,
            TestCase.objects.select_related(
                "author",
                "default_tester",
                "category__product",
                "case_status",
                "priority",
            ),
        )
        require_permission(request.user, "testcases.view_testcase", case)

        return JsonResponse(
            {
                "id": case.pk,
                "summary": case.summary,
                "html": markdown2html(case.text),
                "notes": case.notes or "",
                "author": {"id": case.author_id, "username": case.author.username},
                "defaultTester": self.default_tester(case),
                "product": {
                    "id": case.category.product_id,
                    "name": case.category.product.name,
                },
                "category": case.category.name,
                "status": {
                    "name": case.case_status.name,
                    "isConfirmed": case.case_status.is_confirmed,
                },
                "priority": case.priority.value,
                "createDate": to_local_iso(case.create_date),
                "setupDuration": seconds(case.setup_duration),
                "testingDuration": seconds(case.testing_duration),
                "expectedDuration": seconds(case.expected_duration),
                "isAutomated": case.is_automated,
                "script": case.script or "",
                "arguments": case.arguments or "",
                "requirement": case.requirement or "",
                "extraLink": case.extra_link,
                "executions": self.executions(case),
                "attachments": serialize_attachments(request.user, case),
                "menu": self.menu(request.user, case),
            }
        )

    @staticmethod
    def default_tester(case):
        if case.default_tester is None:
            return None
        return {"id": case.default_tester_id, "username": case.default_tester.username}

    @staticmethod
    def executions(case):
        queryset = case.executions.select_related(
            "run", "run__plan", "tested_by", "status"
        ).order_by("run__plan", "run")

        groups = {}
        for execution in queryset:
            plan = execution.run.plan
            group = groups.setdefault(
                plan.pk,
                {"plan": {"id": plan.pk, "name": plan.name}, "executions": []},
            )

            bugs = []
            for bug in execution.get_bugs():
                bugs.append(bug.url)

            comments = []
            for comment in get_comments(execution):
                comments.append(
                    {
                        "text": comment.comment,
                        "date": to_local_iso(comment.submit_date),
                    }
                )

            group["executions"].append(
                {
                    "id": execution.pk,
                    "runId": execution.run_id,
                    "runSummary": execution.run.summary,
                    "status": {
                        "name": execution.status.name,
                        "icon": execution.status.icon,
                        "color": execution.status.color,
                    },
                    "testedBy": (
                        execution.tested_by.username if execution.tested_by else None
                    ),
                    "stopDate": (
                        to_local_iso(execution.stop_date)
                        if execution.stop_date
                        else None
                    ),
                    "bugs": bugs,
                    "comments": comments,
                }
            )
        return list(groups.values())

    @staticmethod
    def menu(user, case):
        """
        Only what this user is allowed to do with this case.
        """
        items = []
        if has_permission(user, "testcases.change_testcase", case):
            items.append((_("Edit"), reverse("testcases-edit", args=[case.pk])))

        # cloning doesn't respect object permissions
        if user.has_perm("testcases.add_testcase"):
            items.append((_("Clone"), reverse("testcases-clone") + f"?c={case.pk}"))

        items.append(
            (_("History"), reverse("admin:testcases_testcase_history", args=[case.pk]))
        )

        # the admin page which manages the object permissions
        # doesn't respect the object permissions
        if user.has_perm("testcases.change_testcase"):
            items.append(("-", "-"))
            items.append(
                (
                    _("Object permissions"),
                    reverse("admin:testcases_testcase_permissions", args=[case.pk]),
                )
            )

        if has_permission(user, "testcases.delete_testcase", case):
            items.append(("-", "-"))
            items.append(
                (
                    _("Delete"),
                    reverse("admin:testcases_testcase_delete", args=[case.pk]),
                )
            )

        return serialize_menu(items)


class CaseFormView(JsonView):
    """
    The New and Edit pages don't use RPC because it escapes and normalizes
    strings, and saving these again would silently modify the TestCase!
    """

    http_method_names = ["get", "post"]

    @staticmethod
    def form_response(values, notify, templates=(), from_plan=None):
        return JsonResponse(
            {
                "values": values,
                "notify": notify,
                "products": options(Product.objects.all()),
                "categories": options(
                    Category.objects.filter(product_id=to_pk(values["product"]))
                ),
                "statuses": options(TestCaseStatus.objects.all()),
                "priorities": options(Priority.objects.filter(is_active=True), "value"),
                "templates": list(templates),
                "fromPlan": (
                    {"id": from_plan.pk, "name": from_plan.name} if from_plan else None
                ),
            }
        )

    def save(self, request, case, author):
        """
        ``case`` is None when a new TestCase is being created.
        """
        body = self.json_body(request) or {}
        values = body.get("values")
        notify = body.get("notify")
        if not isinstance(values, dict) or not isinstance(notify, dict):
            return self.form_errors({"__all__": [_("Invalid request")]})

        from_plan = body.get("fromPlan") if case is None else None
        errors = type_errors(values, notify, from_plan)
        if errors:
            return self.form_errors(errors)

        plan = get_plan(from_plan) if from_plan is not None else None

        data = case_data(values, author)
        notify_data = {}
        for field in NOTIFY_FIELDS + ("cc_list",):
            notify_data[field] = notify.get(field)

        form = TestCaseForm(data, instance=case, request=request)
        form.populate(product_id=to_pk(data["product"]))

        errors = default_tester_errors(form)
        if not errors:
            errors = form_errors_of(form, NotifyForm(notify_data))
        if errors:
            return self.form_errors(errors)

        with transaction.atomic():
            is_new = form.instance.pk is None
            case = self._save_all(form, notify_data, plan)

        # the receivers send emails and these must see what is in the database
        if is_new:
            NEW_TEST_CASE_SIGNAL.send(sender=case.__class__, instance=case)

        return JsonResponse({"id": case.pk})

    def _save_all(self, form, notify_data, plan):
        if form.instance.pk is None:
            case = form.save()
            if plan:
                plan.add_case(case)
            self._save_notify(case, notify_data)
            return case

        # saving the case sends an email, which depends on
        # the notification settings so these must be up to date
        self._save_notify(form.instance, notify_data)
        return form.save()

    @staticmethod
    def _save_notify(case, notify_data):
        email_settings, _created = TestCaseEmailSettings.objects.get_or_create(
            case=case
        )
        NotifyForm(notify_data, instance=email_settings).save()


class NewCaseFormView(CaseFormView):
    permission = "testcases.add_testcase"

    def get(self, request):
        plan = None
        if request.GET.get("from_plan"):
            plan = get_plan(request.GET["from_plan"])

        product = plan.product if plan else Product.objects.order_by("pk").first()
        category = None
        if product:
            category = Category.objects.filter(product=product).order_by("pk").first()
        status = TestCaseStatus.objects.order_by("pk").first()
        priority = Priority.objects.filter(is_active=True).order_by("pk").first()

        notify = dict.fromkeys(NOTIFY_FIELDS, True)
        notify["cc_list"] = ""

        return self.form_response(
            {
                "summary": "",
                "default_tester": "",
                "product": product.pk if product else None,
                "category": category.pk if category else None,
                "case_status": status.pk if status else None,
                "priority": priority.pk if priority else None,
                "is_automated": False,
                "setup_duration": None,
                "testing_duration": None,
                "text": "",
                "script": "",
                "arguments": "",
                "requirement": "",
                "extra_link": "",
                "notes": "",
            },
            notify,
            Template.objects.order_by("pk").values("id", "name", "text"),
            plan,
        )

    def post(self, request):
        return self.save(request, None, request.user)


class EditCaseFormView(CaseFormView):
    def get_case(self, pk):
        case = get_case(pk)
        require_permission(self.request.user, "testcases.change_testcase", case)
        return case

    def get(self, request, pk):
        case = self.get_case(pk)

        email_settings = (
            TestCaseEmailSettings.objects.filter(case=case).first()
            or TestCaseEmailSettings()
        )
        notify = {}
        for field in NOTIFY_FIELDS:
            notify[field] = getattr(email_settings, field)
        notify["cc_list"] = email_settings.cc_list

        return self.form_response(
            {
                "summary": case.summary,
                # the e-mail address isn't unique but the username is
                "default_tester": (
                    case.default_tester.username if case.default_tester else ""
                ),
                "product": case.category.product_id,
                "category": case.category_id,
                "case_status": case.case_status_id,
                "priority": case.priority_id,
                "is_automated": case.is_automated,
                "setup_duration": seconds(case.setup_duration),
                "testing_duration": seconds(case.testing_duration),
                "text": case.text,
                "script": case.script or "",
                "arguments": case.arguments or "",
                "requirement": case.requirement or "",
                "extra_link": case.extra_link or "",
                "notes": case.notes or "",
            },
            notify,
        )

    def post(self, request, pk):
        case = self.get_case(pk)
        return self.save(request, case, case.author)


class CloneCaseView(JsonView):
    """
    The TestCases which will be cloned are listed via the ``?c=`` query string
    arguments. Invalid values are ignored b/c they can never be cloned!
    """

    http_method_names = ["get", "post"]
    permission = "testcases.add_testcase"

    @staticmethod
    def get(request):
        pks = []
        for case_id in request.GET.getlist("c"):
            pks.append(to_pk(case_id))

        cases = []
        for case in TestCase.objects.filter(pk__in=pks).order_by("pk"):
            cases.append({"id": case.pk, "summary": case.summary})

        plans = TestPlan.objects.filter(cases__pk__in=pks).distinct().order_by("pk")
        return JsonResponse({"cases": cases, "plans": options(plans)})

    def post(self, request):
        body = self.json_body(request)
        if body is None:
            return self.form_errors({"__all__": [_("Invalid request")]})

        data = {}
        for field in ("case", "plan"):
            value = body.get(field)
            if value is None:
                value = []
            if not isinstance(value, list) or not all(is_int(item) for item in value):
                return self.form_errors({field: [_("Invalid value")]})
            data[field] = [to_pk(item) for item in value]

        if not data["case"]:
            return self.form_errors({"case": [_("At least one TestCase is required")]})

        form = CloneCaseForm(data)
        form.populate(case_ids=data["case"])
        if not form.is_valid():
            return self.form_errors(form_errors_of(form))

        cases = list(form.cleaned_data["case"].order_by("pk"))
        plans = list(form.cleaned_data["plan"].order_by("pk"))
        new_cases = []
        with transaction.atomic():
            for case in cases:
                new_cases.append(case.clone(request.user, plans))

        return self.redirect(new_cases[-1], cases, plans)

    @staticmethod
    def redirect(new_case, cases, plans):
        """
        Where to go next, same rules as the legacy page.
        """
        if len(cases) == 1:
            url = reverse("testcases-edit", args=[new_case.pk])
            return JsonResponse({"url": url, "message": ""})

        if len(plans) == 1:
            url = reverse("test_plan_url", args=[plans[0].pk])
            return JsonResponse({"url": url, "message": ""})

        return JsonResponse(
            {
                "url": reverse("plans-search"),
                "message": _("TestCase cloning was successful"),
            }
        )
