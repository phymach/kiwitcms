import { HttpErrorResponse } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { MatSnackBar } from '@angular/material/snack-bar'
import { I18nService } from './i18n.service'
import { RpcError } from './rpc.service'

@Injectable({ providedIn: 'root' })
export class NotifyService {
  private readonly snackBar = inject(MatSnackBar)
  private readonly i18n = inject(I18nService)

  info(message: string): void {
    this.snackBar.open(message, undefined, { duration: 4000 })
  }

  error(message: string): void {
    this.snackBar.open(message, this.i18n.t('Close'), { duration: 10000, politeness: 'assertive' })
  }

  /** Shows any kind of error */
  failure(error: unknown): void {
    this.error(this.describe(error))
  }

  describe(error: unknown): string {
    if (error instanceof RpcError) {
      return error.message
    }
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return this.i18n.t('Cannot connect to the server')
      }
      if (typeof error.error?.error === 'string') {
        return error.error.error
      }
      return error.status === 403
        ? this.i18n.t('Permission denied')
        : `${this.i18n.t('Server error')} (${error.status})`
    }
    console.error(error)
    return this.i18n.t('Unexpected error')
  }
}
