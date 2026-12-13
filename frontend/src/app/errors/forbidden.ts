import { ChangeDetectionStrategy, Component } from '@angular/core'
import { ErrorPage } from './error-page'

@Component({
  selector: 'app-forbidden',
  imports: [ErrorPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<app-error-page [status]="403" />'
})
export class Forbidden {}
