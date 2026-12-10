from django import template

from tcms.ui_api.assets import ng_assets_html

register = template.Library()


@register.simple_tag
def ng_assets():
    return ng_assets_html()
