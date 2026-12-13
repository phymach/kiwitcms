import { ChangeDetectionStrategy, Component, input, output } from '@angular/core'
import { MenuItem } from '../core/models'
import { AppLink } from '../shared/app-link'

@Component({
  selector: 'app-side-nav',
  imports: [AppLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (item of items(); track $index) {
        @if (item.separator) {
          <li class="separator" role="separator"></li>
        } @else if (item.children) {
          <li>
            <details open>
              <summary>{{ item.label }}</summary>
              <app-side-nav [items]="item.children" [path]="path()" (navigated)="navigated.emit()" />
            </details>
          </li>
        } @else {
          <li>
            <a [appLink]="item.url ?? ''" (click)="navigated.emit()"
              [class.current]="item.url === path()"
              [attr.aria-current]="item.url === path() ? 'page' : null">{{ item.label }}</a>
          </li>
        }
      }
    </ul>`,
  styles: `
    ul { list-style: none; margin: 0; padding: 0 0 0 8px; }
    .separator { border-top: 1px solid #dde3dd; margin: 4px 12px; }
    summary { padding: 8px 12px; cursor: pointer; font-weight: 600; color: #455a4a; }
    a { display: block; padding: 7px 12px; border-radius: 16px; color: inherit; text-decoration: none; }
    a:hover { background: #e4ebe4; }
    a.current { background: #c8e6c9; font-weight: 600; }`
})
export class SideNav {
  readonly items = input.required<MenuItem[]>()
  readonly path = input.required<string>()
  readonly navigated = output<void>()
}
