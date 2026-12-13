import os

from django.conf import settings
from django.test import SimpleTestCase
from django.utils.translation import get_supported_language_variant, to_locale


class TestTraditionalChinese(SimpleTestCase):
    def test_browser_language_has_a_catalogue(self):
        """
        Browsers send zh-TW but Django loads the catalogue of the
        language it maps that to, so the directory must be named after it.
        The tests run without compiled .mo files so only look for the .po!
        """
        language = get_supported_language_variant("zh-tw")
        locale_dir = to_locale(language)

        self.assertTrue(
            any(
                os.path.isfile(
                    os.path.join(path, locale_dir, "LC_MESSAGES", "django.po")
                )
                for path in settings.LOCALE_PATHS
            ),
            f"no catalogue for {language} in {settings.LOCALE_PATHS}",
        )
