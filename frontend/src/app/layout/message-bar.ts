import { ChangeDetectionStrategy, Component, inject } from '@angular/core'
import { BootstrapService } from '../core/bootstrap.service'
import { TPipe } from '../shared/t.pipe'

@Component({
  selector: 'app-message-bar',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (message of bootstrap.messages(); track message) {
      <div class="message" [class]="message.level" role="alert">
        <span [innerHTML]="message.html"></span>
        <button type="button" (click)="bootstrap.dismiss(message)" [attr.aria-label]="'Close' | t">
          <span class="material-icons" aria-hidden="true">close</span>
        </button>
      </div>
    }`,
  styles: `
    .message { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 16px;
      margin-bottom: 12px; border-radius: 8px; background: #e3f2fd; border-left: 4px solid #0277bd; }
    .success { background: #e8f5e9; border-color: #2e7d32; }
    .warning { background: #fff8e1; border-color: #f9a825; }
    .danger { background: #ffebee; border-color: #c62828; }
    button { border: 0; background: none; cursor: pointer; }`
})
export class MessageBar {
  readonly bootstrap = inject(BootstrapService)
}
