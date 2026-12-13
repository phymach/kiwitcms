import { PathLocationStrategy } from '@angular/common'
import { Injectable } from '@angular/core'
import { DefaultUrlSerializer, UrlTree } from '@angular/router'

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

/** The router would take the slash at the end of the path for an empty segment, which no route matches. */
export function dropTrailingSlash(url: string): string {
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(url) as RegExpExecArray
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) + rest : url
}

@Injectable()
export class SlashlessUrlSerializer extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    return super.parse(dropTrailingSlash(url))
  }
}
