import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { BootstrapService } from './core/bootstrap.service'
import { Shell } from './layout/shell'

@Component({
  selector: 'app-root',
  imports: [Shell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bootstrap.failed()) {
      <p class="startup-error" role="alert">Cannot connect to the server. <a href="">Try again</a></p>
    } @else {
      <app-shell />
    }`,
  styles: '.startup-error { margin: 48px; font-size: 18px; }'
})
export class App {
  readonly bootstrap = inject(BootstrapService)
}
