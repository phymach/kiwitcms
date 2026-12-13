import { PathLocationStrategy } from '@angular/common'
import { DefaultUrlSerializer, UrlTree } from '@angular/router'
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

export function removeTrailingSlash(url: string): string {
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(url) as RegExpExecArray
  return path.length > 1 && path.endsWith('/') ? path.replace(/\/+$/, '') + rest : url
}

/**
 * Links contain the trailing slash, which the Router would otherwise
 * treat as an additional empty segment, e.g. in navigateByUrl('/plan/1/edit/')
 */
@Injectable()
export class SlashUrlSerializer extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    return super.parse(removeTrailingSlash(url))
  }
}
