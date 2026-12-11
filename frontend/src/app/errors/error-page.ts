import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core'
import { MatCardModule } from '@angular/material/card'
import { I18nService } from '../core/i18n.service'
import { PageService } from '../core/page.service'

@Component({
  selector: 'app-error-page',
  imports: [MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<mat-card appearance="outlined"><mat-card-content><h1>{{ text() }}</h1></mat-card-content></mat-card>'
})
export class ErrorPage {
  /** HTTP status code */
  readonly status = input.required<number>()
  readonly text = computed(() => this.i18n.t(
    this.status() === 403 ? 'Permission denied' : this.status() === 404 ? 'Page not found' : 'Server error'
  ))

  private readonly i18n = inject(I18nService)

  constructor() {
    const page = inject(PageService)
    effect(() => page.setTitle(this.text()))
  }
}
