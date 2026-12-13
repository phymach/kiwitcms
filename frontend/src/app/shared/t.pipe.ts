import { Pipe, PipeTransform, inject } from '@angular/core'
import { I18nService } from '../core/i18n.service'

@Pipe({ name: 't' })
export class TPipe implements PipeTransform {
  private readonly i18n = inject(I18nService)

  transform(msgid: string): string {
    return this.i18n.t(msgid)
  }
}
