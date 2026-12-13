from attachments.models import Attachment
from attachments.views import remove_file_from_disk
from django.core.exceptions import PermissionDenied
from django.http import JsonResponse
from django.shortcuts import get_object_or_404

from tcms.ui_api.base import JsonView
from tcms.ui_api.bootstrap import to_local_iso


def can_delete(user, attachment):
    """
    Same rules as ``attachments.views.delete_attachment()``.
    """
    return (
        user.has_perm("attachments.delete_attachment") and user == attachment.creator
    ) or user.has_perm("attachments.delete_foreign_attachments")


def serialize_attachments(user, obj):
    result = []
    for attachment in Attachment.objects.attachments_for_object(obj).select_related(
        "creator"
    ):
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


class DeleteAttachmentView(JsonView):
    http_method_names = ["post"]

    @staticmethod
    def post(request, pk):
        attachment = get_object_or_404(Attachment, pk=pk)
        if not can_delete(request.user, attachment):
            raise PermissionDenied

        remove_file_from_disk(attachment.attachment_file)
        attachment.delete()
        return JsonResponse({})
