import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked, viewChild } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { NotifyService } from '../core/notify.service'
import { Option } from '../core/models'
import { RpcService } from '../core/rpc.service'
import { Autocomplete } from '../shared/autocomplete'
import { TPipe } from '../shared/t.pipe'

@Component({
  selector: 'app-case-components',
  imports: [MatButtonModule, MatCardModule, MatIconModule, Autocomplete, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Components' | t }}</h2>
        @for (component of rows(); track component.id) {
          <div class="item">
            <span>{{ component.name }}</span>
            @if (canRemove()) {
              <button matIconButton type="button" (click)="remove(component)" [title]="'Delete' | t"
                [attr.aria-label]="('Delete' | t) + ' ' + component.name"><mat-icon>delete</mat-icon></button>
            }
          </div>
        } @empty {
          <span class="muted">{{ 'No records found' | t }}</span>
        }
        @if (canAdd()) {
          <div class="add no-print">
            <app-autocomplete [label]="'Component' | t" [search]="search" [minLength]="3"
              (picked)="add($event.name)" (entered)="add($event)" />
            <button matIconButton type="button" (click)="add(autocomplete()?.text() ?? '')"
              [attr.aria-label]="'Add' | t" [title]="'Add' | t"><mat-icon>add</mat-icon></button>
          </div>
        }
      </mat-card-content>
    </mat-card>`,
  styles: `
    .item { display: flex; align-items: center; justify-content: space-between; overflow-wrap: anywhere; }
    .add { display: flex; align-items: center; margin-top: 12px; app-autocomplete { flex: 1; } }`
})
export class CaseComponents {
  readonly caseId = input.required<number>()
  readonly productId = input.required<number>()
  readonly canAdd = input(false)
  readonly canRemove = input(false)

  readonly rows = signal<Option[]>([])

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)
  private readonly autocomplete = viewChild(Autocomplete)
  private loads = 0

  readonly search = async (text: string): Promise<Option[]> => {
    const found = await this.rpc.call<Option[]>('Component.filter', { name__icontains: text, product: this.productId() })
    return [...new Map(found.map(item => [item.id, item])).values()]
  }

  constructor() {
    effect(() => {
      const caseId = this.caseId()
      untracked(() => {
        this.rows.set([])
        void this.load(caseId)
      })
    })
  }

  async add(name: string): Promise<void> {
    name = name.trim()
    if (!name) {
      return
    }
    try {
      await this.rpc.call('TestCase.add_component', [this.caseId(), name])
      this.autocomplete()?.clear()
    } catch (error) {
      this.notify.failure(error)
    }
    await this.load(this.caseId())
  }

  async remove(component: { id: number }): Promise<void> {
    try {
      await this.rpc.call('TestCase.remove_component', [this.caseId(), component.id])
    } catch (error) {
      this.notify.failure(error)
    }
    await this.load(this.caseId())
  }

  /** only the result of the latest request is used */
  private async load(caseId: number): Promise<void> {
    const load = ++this.loads
    try {
      const rows = await this.rpc.call<Option[]>('Component.filter', { cases: caseId })
      if (load === this.loads) {
        this.rows.set(rows)
      }
    } catch (error) {
      if (load === this.loads) {
        this.notify.failure(error)
      }
    }
  }
}
