import { PathLocationStrategy } from '@angular/common'
import { Injectable } from '@angular/core'

// /plan/<id>/<slug> is the only URL without a trailing slash
const SLUG = /^\/plan\/\d+\/(?!(?:edit|clone)$)[^/]+$/

export function addTrailingSlash(url: string): string {
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(url) as RegExpExecArray
  return path.endsWith('/') || SLUG.test(path) ? url : `${path}/${rest}`
}

/** Angular removes the trailing slash which Django requires. */
@Injectable()
export class SlashLocationStrategy extends PathLocationStrategy {
  override prepareExternalUrl(internal: string): string {
    return addTrailingSlash(super.prepareExternalUrl(internal))
  }
}
