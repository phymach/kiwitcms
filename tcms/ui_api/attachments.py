from attachments.models import Attachment
from attachments.views import remove_file_from_disk
from django.core.exceptions import PermissionDenied
from django.http import JsonResponse
from django.shortcuts import get_object_or_404

from tcms.ui_api.base import JsonView


def can_delete(user, attachment):
    """
    Same rules as ``attachments.views.delete_attachment()``.
    """
    return (
        user.has_perm("attachments.delete_attachment") and user == attachment.creator
    ) or user.has_perm("attachments.delete_foreign_attachments")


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
