import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http'
import { inject } from '@angular/core'
import { NEVER, catchError, throwError } from 'rxjs'
import { REDIRECT_TO_LOGIN } from './login'

/** Sends the user to the login page when the session has expired. */
export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const redirectToLogin = inject(REDIRECT_TO_LOGIN)

  return next(request).pipe(catchError((error: HttpErrorResponse) => {
    if (error.status === 401) {
      redirectToLogin()
      // the page is going away so there is nothing more to do
      return NEVER
    }
    return throwError(() => error)
  }))
}
