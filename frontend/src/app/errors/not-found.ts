import { ChangeDetectionStrategy, Component } from '@angular/core'
import { ErrorPage } from './error-page'

@Component({
  selector: 'app-not-found',
  imports: [ErrorPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<app-error-page [status]="404" />'
})
export class NotFound {}
