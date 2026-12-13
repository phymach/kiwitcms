import os
import re
from html.parser import HTMLParser

from django.conf import settings
from django.utils.html import format_html, format_html_join
from django.utils.safestring import mark_safe

# deployUrl in frontend/angular.json
DEPLOY_URL = "/static/ng/"

_cache = {}  # pylint: disable=invalid-name


class _AssetsParser(HTMLParser):
    """
    Collects the scripts and stylesheets of the Angular application.
    """

    def __init__(self):
        super().__init__()
        self.tags = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("src"):
            self.tags.append(("script", attrs["src"]))
        elif tag == "link" and attrs.get("rel") in ("stylesheet", "modulepreload"):
            self.tags.append((attrs["rel"], attrs.get("href", "")))


def _static_url(url):
    prefix = settings.STATIC_URL.rstrip("/") + "/ng/"
    return prefix + re.sub(f"^{re.escape(DEPLOY_URL)}", "", url)


def _render(index_html):
    try:
        with open(index_html, encoding="utf-8") as file:
            content = file.read()
    except FileNotFoundError:
        return mark_safe(  # nosec:B703:B308:blacklist
            "<!-- tcms/static/ng/index.html is missing, see frontend/README.md -->"
        )

    parser = _AssetsParser()
    parser.feed(content)

    result = []
    for kind, url in parser.tags:
        url = _static_url(url)
        if kind == "script":
            html = format_html('<script type="module" src="{}"></script>', url)
        else:
            html = format_html('<link rel="{}" href="{}">', kind, url)
        result.append((html,))

    return format_html_join("\n", "{}", result)


def ng_assets_html():
    """
    HTML tags which load the Angular application, taken from the index.html
    file produced by ``npm run build``.
    """
    index_html = os.path.join(settings.TCMS_ROOT_PATH, "static", "ng", "index.html")

    if settings.DEBUG:
        return _render(index_html)

    if index_html not in _cache:
        _cache[index_html] = _render(index_html)
    return _cache[index_html]
