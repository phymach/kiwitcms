import { Injectable, inject } from '@angular/core'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { I18nService } from '../core/i18n.service'

@Injectable()
export class PaginatorIntl extends MatPaginatorIntl {
  private readonly i18n = inject(I18nService)
  override itemsPerPageLabel = this.i18n.t('Items per page') + ':'
  override firstPageLabel = this.i18n.t('First page')
  override lastPageLabel = this.i18n.t('Last page')
  override nextPageLabel = this.i18n.t('Next page')
  override previousPageLabel = this.i18n.t('Previous page')

  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    const start = length === 0 ? 0 : page * pageSize + 1
    return `${start} – ${Math.min((page + 1) * pageSize, length)} / ${length}`
  }
}
