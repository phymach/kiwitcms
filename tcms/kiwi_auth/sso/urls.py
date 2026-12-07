# -*- coding: utf-8 -*-
# NOTE: we don't include ``social_django.urls`` b/c we don't want to
# expose the disconnect endpoints!
from django.urls import re_path

from tcms.kiwi_auth.sso import views

app_name = "social"

urlpatterns = [
    re_path(r"^login/(?P<backend>[^/]+)/$", views.SSOBegin.as_view(), name="begin"),
    re_path(
        r"^complete/(?P<backend>[^/]+)/$",
        views.SSOComplete.as_view(),
        name="complete",
    ),
]
