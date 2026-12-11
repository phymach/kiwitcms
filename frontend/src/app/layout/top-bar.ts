import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatIconModule } from '@angular/material/icon'
import { MatMenuModule } from '@angular/material/menu'
import { BootstrapService } from '../core/bootstrap.service'
import { PageService } from '../core/page.service'
import { AppLink } from '../shared/app-link'
import { TPipe } from '../shared/t.pipe'
import { ServerClock } from './clock'

@Component({
  selector: 'app-top-bar',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, AppLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './top-bar.html',
  styles: `
    header { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 12px; background: #1b5e20; color: #fff;
      --mat-icon-button-icon-color: #fff; --mat-button-text-label-text-color: #fff; }
    .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 18px; }
    img { display: block; }
    @media (max-width: 600px) { .clock, .username { display: none; } }
    form { display: none; }`
})
export class TopBar {
  readonly path = input.required<string>()
  readonly toggleMenu = output<void>()
  readonly bootstrap = inject(BootstrapService)
  readonly page = inject(PageService)
  readonly data = this.bootstrap.data
  readonly username = encodeURIComponent(this.data.user.username)
  readonly time = signal('')

  readonly translationMode = computed(() => {
    const language = this.data.language === 'eo' ? '' : '&language=eo'
    return `${this.data.urls.translationMode}?next=${encodeURIComponent(this.path())}${language}`
  })

  constructor() {
    const clock = new ServerClock(this.data.serverTime)
    const update = () => this.time.set(`${clock.time()} ${this.data.timeZone}`)
    update()
    const timer = setInterval(update, 10_000)
    inject(DestroyRef).onDestroy(() => clearInterval(timer))
  }
}
