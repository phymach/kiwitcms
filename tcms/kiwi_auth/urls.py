# -*- coding: utf-8 -*-
from django.conf import settings
from django.contrib.auth import views as contrib_auth_views
from django.urls import path, re_path

from tcms.kiwi_auth import views
from tcms.kiwi_auth.sso.utils import require_local_login

urlpatterns = [
    re_path(
        r"^(?P<pk>\d+)/profile/$",
        views.Profile.as_view(),
        name="tcms-profile",
    ),
    re_path(
        r"^confirm/(?P<activation_key>[A-Za-z0-9\-]+)/$",
        views.Confirm.as_view(),
        name="tcms-confirm",
    ),
    re_path(
        r"^login/$", views.LoginViewWithCustomTemplate.as_view(), name="tcms-login"
    ),
    re_path(
        r"^logout/$",
        views.LogoutView.as_view(),
        name="tcms-logout",
    ),
    re_path(
        r"^passwordreset/$",
        views.PasswordResetView.as_view(),
        name="tcms-password_reset",
    ),
    re_path(
        r"^passwordreset/done/$",
        require_local_login(contrib_auth_views.PasswordResetDoneView.as_view()),
        name="password_reset_done",
    ),
    path(
        "passwordreset/confirm/<uidb64>/<token>/",
        require_local_login(contrib_auth_views.PasswordResetConfirmView.as_view()),
        name="password_reset_confirm",
    ),
    re_path(
        r"^passwordreset/complete/$",
        require_local_login(contrib_auth_views.PasswordResetCompleteView.as_view()),
        name="password_reset_complete",
    ),
    re_path(
        r"^(?P<pk>\d+)/reset-user-email/$",
        views.ResetUserEmail.as_view(),
        name="reset-user-email",
    ),
    re_path(
        r"^admin-users/$",
        views.UsersRouter.as_view(),
        name="admin-users-router",
    ),
    re_path(
        r"^admin-groups/$",
        views.GroupsRouter.as_view(),
        name="admin-groups-router",
    ),
]

if settings.REGISTRATION_ENABLED:
    urlpatterns.append(
        re_path(r"^register/$", views.Register.as_view(), name="tcms-register")
    )
