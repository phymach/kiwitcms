import { inject } from '@angular/core'
import { CanDeactivateFn } from '@angular/router'
import { Dialogs } from '../shared/dialogs'
import { I18nService } from './i18n.service'

export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean
}

export const unsavedGuard: CanDeactivateFn<HasUnsavedChanges> = component => {
  if (!component.hasUnsavedChanges()) {
    return true
  }
  return inject(Dialogs).confirm(inject(I18nService).t('You have unsaved changes. Leave this page?'))
}
