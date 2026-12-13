import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { UiApiService } from '../core/ui-api.service'
import { AppLink } from './app-link'
import { Dialogs } from './dialogs'
import { formatDate, readAsBase64 } from './files'
import { TPipe } from './t.pipe'

export interface Attachment {
  id: number
  filename: string
  url: string
  owner: { id: number, username: string }
  created: string
  canDelete: boolean
}

@Component({
  selector: 'app-attachments-card',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatProgressBarModule, AppLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Attachments' | t }}</h2>
        @for (attachment of attachments(); track attachment.id) {
          <div class="item">
            <div class="text">
              <a [href]="attachment.url">{{ attachment.filename }}</a>
              <div class="muted">
                <a [appLink]="'/accounts/' + attachment.owner.id + '/profile/'">{{ attachment.owner.username }}</a>,
                {{ date(attachment.created) }}
              </div>
            </div>
            @if (attachment.canDelete) {
              <button matIconButton type="button" (click)="remove(attachment)" [title]="'Delete' | t"
                [attr.aria-label]="('Delete' | t) + ' ' + attachment.filename"><mat-icon>delete</mat-icon></button>
            }
          </div>
        } @empty {
          <span class="muted">{{ 'No records found' | t }}</span>
        }
        @if (busy()) {
          <mat-progress-bar mode="indeterminate" />
        }
        @if (canAdd()) {
          <p class="no-print">
            <button matButton="outlined" type="button" [disabled]="busy()" (click)="file.click()">
              <mat-icon>attach_file</mat-icon>{{ 'Add' | t }}
            </button>
            <input #file type="file" hidden (change)="upload(file)">
          </p>
        }
      </mat-card-content>
    </mat-card>`,
  styles: `
    .item { display: flex; align-items: center; padding: 4px 0; border-bottom: 1px solid #eef2ee; }
    .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }`
})
export class AttachmentsCard {
  readonly model = input.required<string>()
  readonly objectId = input.required<number>()
  readonly attachments = input.required<Attachment[]>()
  readonly canAdd = input(false)
  readonly changed = output<void>()

  readonly busy = signal(false)
  readonly date = formatDate

  private readonly rpc = inject(RpcService)
  private readonly api = inject(UiApiService)
  private readonly dialogs = inject(Dialogs)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)

  async upload(element: HTMLInputElement): Promise<void> {
    const file = element.files?.[0]
    if (file) {
      await this.run(async () => this.rpc.call(
        `${this.model()}.add_attachment`, [this.objectId(), file.name, await readAsBase64(file)]
      ))
    }
    // otherwise the same file can't be selected again
    element.value = ''
  }

  async remove(attachment: Attachment): Promise<void> {
    if (await this.dialogs.confirm(this.i18n.t('Are you sure you want to delete this attachment?'))) {
      await this.run(() => this.api.post(`attachments/${attachment.id}/delete/`))
    }
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true)
    try {
      await action()
      this.changed.emit()
    } catch (error) {
      this.notify.failure(error)
    } finally {
      this.busy.set(false)
    }
  }
}
