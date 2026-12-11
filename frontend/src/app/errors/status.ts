import { HttpErrorResponse } from '@angular/common/http'

/** HTTP status code of an error that prevents a page from being shown */
export function errorStatus(error: unknown): number {
  return error instanceof HttpErrorResponse && error.status ? error.status : 500
}
