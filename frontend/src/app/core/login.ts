import { InjectionToken } from '@angular/core'

export function loginUrl(location: Pick<Location, 'pathname' | 'search'>): string {
  return '/accounts/login/?next=' + encodeURIComponent(location.pathname + location.search)
}

export const REDIRECT_TO_LOGIN = new InjectionToken<() => void>('REDIRECT_TO_LOGIN', {
  providedIn: 'root',
  factory: () => () => window.location.assign(loginUrl(window.location))
})
