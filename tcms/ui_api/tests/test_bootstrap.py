# pylint: disable=attribute-defined-outside-init
import os
import tempfile
from http import HTTPStatus

from django import test
from django.contrib.messages import constants
from django.contrib.messages.storage.fallback import FallbackStorage
from django.test import RequestFactory
from django.urls import reverse

from tcms.tests import LoggedInTestCase, user_should_have_perm
from tcms.ui_api import assets
from tcms.ui_api.bootstrap import BootstrapView
from tcms.ui_api.menu import serialize_menu


class TestBootstrap(LoggedInTestCase):
    url = reverse("ui-bootstrap")

    def test_anonymous_user(self):
        self.client.logout()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.UNAUTHORIZED)
        self.assertIn("error", response.json())

    def test_logged_in_user(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertEqual(response.headers["Cache-Control"], "no-store")

        data = response.json()
        self.assertEqual(data["user"]["id"], self.tester.pk)
        self.assertEqual(data["user"]["username"], self.tester.username)
        self.assertEqual(data["permissions"], ["testplans.view_testplan"])
        self.assertTrue(data["csrfToken"])
        self.assertEqual(data["messages"], [])

    def links(self):
        result = []
        items = self.client.get(self.url).json()["menu"]
        while items:
            item = items.pop()
            result.append(item.get("url"))
            items.extend(item.get("children", []))
        return result

    def test_menu_respects_permissions(self):
        user_should_have_perm(self.tester, "testplans.view_testplan")
        self.assertIn(reverse("plans-search"), self.links())
        self.assertNotIn(reverse("plans-new"), self.links())

        user_should_have_perm(self.tester, "testplans.add_testplan")
        self.assertIn(reverse("plans-new"), self.links())

    def test_menu_hides_case_search_without_permission(self):
        self.assertNotIn(reverse("testcases-search"), self.links())

        user_should_have_perm(self.tester, "testcases.view_testcase")
        self.assertIn(reverse("testcases-search"), self.links())

    def test_messages_are_shown_only_once(self):
        request = RequestFactory().get(self.url)
        request.user = self.tester
        request.session = self.client.session
        # pylint: disable=protected-access
        request._messages = FallbackStorage(request)
        request._messages.add(constants.ERROR, "<b>Hello</b>")

        response = BootstrapView.as_view()(request)
        self.assertContains(response, "<b>Hello</b>")
        self.assertTrue(request._messages.used)


class TestI18N(test.TestCase):
    def test_does_not_require_login(self):
        response = self.client.get(reverse("ui-i18n"))
        self.assertEqual(response.status_code, HTTPStatus.OK)
        self.assertIn("catalog", response.json())


class TestSerializeMenu(test.SimpleTestCase):
    def test_nested_items(self):
        menu = [
            (
                "A",
                [
                    ("One", "/one/"),
                    ("-", "-"),
                    (),
                    ("More", [("Two", "/two/")]),
                ],
            ),
            ("EMPTY", []),
        ]
        self.assertEqual(
            serialize_menu(menu),
            [
                {
                    "label": "A",
                    "children": [
                        {"label": "One", "url": "/one/"},
                        {"label": "-", "separator": True},
                        {
                            "label": "More",
                            "children": [{"label": "Two", "url": "/two/"}],
                        },
                    ],
                }
            ],
        )

    def test_extra_separators_are_removed(self):
        menu = [
            ("-", "-"),
            ("One", "/one/"),
            ("-", "-"),
            ("Two", "/two/"),
            ("-", "-"),
            ("Three", "/three/"),
            ("-", "-"),
        ]
        self.assertEqual(
            serialize_menu(menu, {"/two/"}),
            [
                {"label": "One", "url": "/one/"},
                {"label": "-", "separator": True},
                {"label": "Three", "url": "/three/"},
            ],
        )


class TestAssets(test.SimpleTestCase):
    def test_not_built(self):
        with (
            tempfile.TemporaryDirectory() as path,
            test.override_settings(TCMS_ROOT_PATH=path),
        ):
            self.assertTrue(assets.ng_assets_html().startswith("<!--"))

    @test.override_settings(STATIC_URL="/files/")
    def test_only_scripts_and_stylesheets_are_used(self):
        with (
            tempfile.TemporaryDirectory() as path,
            test.override_settings(TCMS_ROOT_PATH=path),
        ):
            os.makedirs(os.path.join(path, "static", "ng"))
            index_html = os.path.join(path, "static", "ng", "index.html")
            with open(index_html, "w", encoding="utf-8") as file:
                file.write(
                    '<html><head><base href="/"><title>x</title>'
                    '<link rel="icon" href="x.ico">'
                    '<link rel="stylesheet" href="/static/ng/styles-1.css">'
                    '<link rel="modulepreload" href="chunk-1.js"></head><body>'
                    "<script>inline()</script>"
                    '<script src="/static/ng/main-1.js" type="module"></script>'
                )

            self.assertEqual(
                assets.ng_assets_html(),
                '<link rel="stylesheet" href="/files/ng/styles-1.css">\n'
                '<link rel="modulepreload" href="/files/ng/chunk-1.js">\n'
                '<script type="module" src="/files/ng/main-1.js"></script>',
            )
