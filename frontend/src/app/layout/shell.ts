import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core'
import { NavigationEnd, Router, RouterOutlet } from '@angular/router'
import { BootstrapService } from '../core/bootstrap.service'
import { MessageBar } from './message-bar'
import { SideNav } from './side-nav'
import { TopBar } from './top-bar'

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, MessageBar, SideNav, TopBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bootstrap.nonav) {
      <main><app-message-bar /><router-outlet /></main>
    } @else {
      <app-top-bar class="no-print" [path]="path()" (toggleMenu)="toggle()" />
      <div class="body">
        @if (open()) {
          <nav class="no-print"><app-side-nav [items]="bootstrap.data.menu" [path]="path()" (navigated)="closeOnMobile()" /></nav>
          <button type="button" class="backdrop no-print" tabindex="-1" aria-hidden="true" (click)="toggle()"></button>
        }
        <main><app-message-bar /><router-outlet /></main>
      </div>
    }`,
  styles: `
    app-top-bar { position: sticky; top: 0; z-index: 20; display: block; }
    .body { display: flex; }
    nav { flex: 0 0 240px; box-sizing: border-box; width: 240px; padding: 8px 8px 48px 0; background: #f1f5f1;
      position: sticky; top: 56px; height: calc(100vh - 56px); overflow-y: auto; }
    main { flex: 1; min-width: 0; max-width: 1600px; margin: 0 auto; padding: 24px 24px 64px; box-sizing: border-box; }
    .backdrop { display: none; }
    @media (max-width: 959px) {
      nav { position: fixed; z-index: 15; box-shadow: 0 0 16px rgba(0, 0, 0, .4); }
      .backdrop { display: block; position: fixed; inset: 56px 0 0; z-index: 14; border: 0; background: rgba(0, 0, 0, .3); }
      main { padding: 16px 12px 64px; }
    }`
})
export class Shell {
  readonly bootstrap = inject(BootstrapService)
  readonly open = signal(window.innerWidth >= 960)
  readonly path = signal(window.location.pathname)

  constructor() {
    inject(Router).events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.path.set(window.location.pathname)
      }
    })
  }

  toggle(): void {
    this.open.update(open => !open)
  }

  closeOnMobile(): void {
    if (window.innerWidth < 960) {
      this.open.set(false)
    }
  }
}
