import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http'
import { inject } from '@angular/core'
import { catchError, from, switchMap, throwError } from 'rxjs'
import { BootstrapService } from './bootstrap.service'

/** Adds the CSRF token, which can't be read from its HttpOnly cookie. */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.method === 'GET' || !request.url.startsWith('/ui-api/')) {
    return next(request)
  }

  const bootstrap = inject(BootstrapService)
  const withToken = () => request.clone({ setHeaders: { 'X-CSRFToken': bootstrap.csrfToken } })

  return next(withToken()).pipe(catchError((error: HttpErrorResponse) => {
    // a 403 which isn't JSON comes from the CSRF protection. The token changes
    // after logging in again in another tab, so get the new one
    if (error.status === 403 && typeof error.error === 'string') {
      return from(bootstrap.load()).pipe(switchMap(() => next(withToken())))
    }
    return throwError(() => error)
  }))
}
