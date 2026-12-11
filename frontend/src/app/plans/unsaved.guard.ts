import { inject } from '@angular/core'
import { CanDeactivateFn } from '@angular/router'
import { I18nService } from '../core/i18n.service'
import { Dialogs } from '../shared/dialogs'

export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean
}

export const unsavedGuard: CanDeactivateFn<HasUnsavedChanges> = component => {
  if (!component.hasUnsavedChanges()) {
    return true
  }
  return inject(Dialogs).confirm(inject(I18nService).t('You have unsaved changes. Leave this page?'))
}
