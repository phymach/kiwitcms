# -*- coding: utf-8 -*-
"""
Custom python-social-auth pipeline steps, see ``SOCIAL_AUTH_PIPELINE``.

Each step follows the social-core convention::

    def step(strategy, backend, details, response, user=None, is_new=False,
             *args, **kwargs) -> dict | None
"""

# pylint: disable=unused-argument, keyword-arg-before-vararg, too-many-arguments
# pylint: disable=too-many-positional-arguments, too-many-locals

import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group

from tcms.kiwi_auth.sso.exceptions import (
    SSOAccountInactive,
    SSOAccountNotProvisioned,
    SSOAccountPendingApproval,
    SSOAmbiguousEmail,
)
from tcms.kiwi_auth.sso.utils import normalize_group
from tcms.signals import USER_REGISTERED_SIGNAL
from tcms.utils.permissions import initiate_user_with_default_setups

logger = logging.getLogger("tcms.kiwi_auth.sso")

User = get_user_model()  # pylint: disable=invalid-name


def _claim(backend, response, name):
    """
    Read a claim from the merged token/userinfo response, falling back
    to the validated ID token.
    """
    if response and name in response:
        return response.get(name)
    id_token = getattr(backend, "id_token", None)
    if isinstance(id_token, dict):
        return id_token.get(name)
    return None


def remember_sub(strategy, backend, details, response, *args, **kwargs):
    strategy.session_set("sso_pending_sub", kwargs.get("uid"))


def associate_by_verified_email(
    strategy, backend, details, response, user=None, *args, **kwargs
):
    if user or not settings.SSO_ASSOCIATE_BY_EMAIL:
        return None

    email = details.get("email")
    if not email or _claim(backend, response, "email_verified") is not True:
        return None

    candidates = User.objects.filter(email__iexact=email)
    count = candidates.count()
    if count == 0:
        return None
    if count > 1:
        raise SSOAmbiguousEmail(backend, code="identity_in_use", stage="pipeline")

    return {"user": candidates.get(), "is_new": False}


def require_provisioned_user(
    strategy, backend, details, response, user=None, *args, **kwargs
):
    if user is None and not settings.SSO_AUTO_CREATE_USERS:
        raise SSOAccountNotProvisioned(
            backend, code="authentication_disallowed", stage="pipeline"
        )


def initiate_new_user(
    strategy, backend, details, response, user=None, is_new=False, *args, **kwargs
):
    if not is_new or user is None:
        return

    initiate_user_with_default_setups(user)
    user.is_active = settings.AUTO_APPROVE_NEW_USERS
    user.save(update_fields=["is_active"])

    USER_REGISTERED_SIGNAL.send(
        sender=backend.__class__, request=strategy.request, user=user
    )


def sync_profile(strategy, backend, details, response, user=None, *args, **kwargs):
    if user is None:
        return

    changed = []
    for field, claim in (
        ("first_name", "given_name"),
        ("last_name", "family_name"),
        ("email", "email"),
    ):
        value = _claim(backend, response, claim)
        if value and isinstance(value, str) and getattr(user, field) != value:
            setattr(user, field, value)
            changed.append(field)

    if changed:
        user.save(update_fields=changed)


def sync_groups(strategy, backend, details, response, user=None, *args, **kwargs):
    if user is None:
        return

    raw_groups = _claim(backend, response, settings.SSO_GROUPS_CLAIM) or []
    if isinstance(raw_groups, str):
        raw_groups = [raw_groups]
    idp_groups = {normalize_group(grp) for grp in raw_groups if isinstance(grp, str)}

    mapping = settings.SSO_GROUP_MAPPING or {}
    managed = set()
    wanted = set()
    for idp_group, kiwi_groups in mapping.items():
        managed |= set(kiwi_groups)
        if normalize_group(idp_group) in idp_groups:
            wanted |= set(kiwi_groups)

    if managed:
        existing = Group.objects.filter(name__in=managed)
        for missing in sorted(managed - set(existing.values_list("name", flat=True))):
            logger.warning(
                "SSO group mapping refers to non-existing group '%s', skipping",
                missing,
            )

        user.groups.add(*existing.filter(name__in=wanted))
        user.groups.remove(*existing.exclude(name__in=wanted))

    superuser_groups = {
        normalize_group(grp) for grp in settings.SSO_SUPERUSER_GROUPS if grp
    }
    if superuser_groups:
        is_superuser = bool(idp_groups & superuser_groups)
        if user.is_superuser != is_superuser:
            user.is_superuser = is_superuser
            user.save(update_fields=["is_superuser"])


def deny_inactive(
    strategy, backend, details, response, user=None, is_new=False, *args, **kwargs
):
    if user is not None and not user.is_active:
        if is_new:
            raise SSOAccountPendingApproval(
                backend, code="authentication_disallowed", stage="pipeline"
            )
        raise SSOAccountInactive(
            backend, code="authentication_disallowed", stage="pipeline"
        )


def store_id_token(strategy, backend, details, response, *args, **kwargs):
    strategy.session_set("sso_id_token", (response or {}).get("id_token"))
    strategy.session_pop("sso_pending_sub")
