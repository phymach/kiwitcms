from django.urls import NoReverseMatch, reverse

# links which must not be shown to users without the corresponding permission
LINK_PERMISSIONS = {
    "plans-new": "testplans.add_testplan",
    "plans-search": "testplans.view_testplan",
    "testcases-search": "testcases.view_testcase",
    "testcases-new": "testcases.add_testcase",
    "testruns-new": "testruns.add_testrun",
    "bugs-new": "bugs.add_bug",
}


def forbidden_links(user):
    result = set()
    for url_name, perm in LINK_PERMISSIONS.items():
        if user.has_perm(perm):
            continue

        try:
            result.add(reverse(url_name))
        except NoReverseMatch:
            # this part of Kiwi TCMS can be disabled
            pass
    return result


def drop_extra_separators(items):
    """
    No separators at the beginning, at the end or next to each other.
    """
    result = []
    for item in items:
        if item.get("separator") and (not result or result[-1].get("separator")):
            continue
        result.append(item)

    if result and result[-1].get("separator"):
        result.pop()
    return result


def serialize_menu(items, hidden_links=()):
    """
    Converts the format of ``settings.MENU_ITEMS`` to JSON. Entries without
    anything inside, for example an empty MORE menu, are left out.
    """
    result = []
    for item in items:
        if not item:
            continue

        label, target = item
        if label == "-":
            result.append({"label": "-", "separator": True})
        elif isinstance(target, (list, tuple)):
            children = serialize_menu(target, hidden_links)
            if children:
                result.append({"label": str(label), "children": children})
        elif str(target) not in hidden_links:
            result.append({"label": str(label), "url": str(target)})

    return drop_extra_separators(result)
