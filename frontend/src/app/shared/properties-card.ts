import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatChipsModule } from '@angular/material/chips'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { TPipe } from './t.pipe'

export interface PropertyRow { id: number, name: string, value: string }

export function groupProperties(rows: PropertyRow[]): { name: string, values: { id: number, value: string }[] }[] {
  const groups = new Map<string, { name: string, values: { id: number, value: string }[] }>()
  for (const row of rows) {
    const group = groups.get(row.name) ?? { name: row.name, values: [] }
    group.values.push({ id: row.id, value: row.value })
    groups.set(row.name, group)
  }
  return [...groups.values()]
}

/** Splits at the first =, both sides must not be empty */
export function parseProperty(text: string): { name: string, value: string } | null {
  const index = text.indexOf('=')
  if (index < 0) {
    return null
  }
  const name = text.slice(0, index).trim()
  const value = text.slice(index + 1).trim()
  return name && value ? { name, value } : null
}

@Component({
  selector: 'app-properties-card',
  imports: [FormsModule, MatButtonModule, MatCardModule, MatChipsModule, MatFormFieldModule, MatIconModule, MatInputModule, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Parameters' | t }}</h2>
        @for (group of groups(); track group.name) {
          <div class="group">
            <div class="name">
              <strong>{{ group.name }}</strong>
              @if (canRemove()) {
                <button matIconButton type="button" (click)="removeProperty(group.name)" [title]="'Delete' | t"
                  [attr.aria-label]="('Delete' | t) + ' ' + group.name"><mat-icon>delete</mat-icon></button>
              }
            </div>
            <mat-chip-set>
              @for (item of group.values; track item.id) {
                <mat-chip [removable]="canRemove()" (removed)="removeValue(item.id)">
                  {{ item.value }}
                  @if (canRemove()) {
                    <button matChipRemove type="button" [attr.aria-label]="('Delete' | t) + ' ' + item.value">
                      <mat-icon>cancel</mat-icon>
                    </button>
                  }
                </mat-chip>
              }
            </mat-chip-set>
          </div>
        } @empty {
          <span class="muted">{{ 'No records found' | t }}</span>
        }
        @if (canAdd()) {
          <div class="add no-print">
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>{{ 'name=value' | t }}</mat-label>
              <input matInput [(ngModel)]="text" (keydown.enter)="add(text())">
            </mat-form-field>
            <button matIconButton type="button" (click)="add(text())" [attr.aria-label]="'Add' | t" [title]="'Add' | t">
              <mat-icon>add</mat-icon>
            </button>
          </div>
        }
      </mat-card-content>
    </mat-card>`,
  styles: `
    .group { padding: 4px 0; border-bottom: 1px solid #eef2ee; }
    .name { display: flex; align-items: center; justify-content: space-between; }
    .add { display: flex; align-items: center; margin-top: 12px; mat-form-field { flex: 1; } }`
})
export class PropertiesCard {
  /** the RPC methods <model>.properties, add_property and remove_property must exist */
  readonly model = input.required<string>()
  /** name of the field which refers to the object, e.g. case */
  readonly attr = input.required<string>()
  readonly objectId = input.required<number>()
  readonly canAdd = input(false)
  readonly canRemove = input(false)

  readonly rows = signal<PropertyRow[]>([])
  readonly groups = computed(() => groupProperties(this.rows()))
  readonly text = signal('')

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)
  private readonly i18n = inject(I18nService)

  constructor() {
    effect(() => {
      this.model()
      this.attr()
      this.objectId()
      untracked(() => {
        this.rows.set([])
        void this.load()
      })
    })
  }

  async add(text: string): Promise<void> {
    const property = parseProperty(text)
    if (!property) {
      this.notify.error(this.i18n.t('Enter the parameter as name=value, both parts are required'))
      return
    }
    await this.change(`${this.model()}.add_property`, [this.objectId(), property.name, property.value], true)
  }

  removeProperty(name: string): Promise<void> {
    return this.change(`${this.model()}.remove_property`, { [this.attr()]: this.objectId(), name })
  }

  removeValue(pk: number): Promise<void> {
    return this.change(`${this.model()}.remove_property`, { pk })
  }

  private async change(method: string, params: unknown, clear = false): Promise<void> {
    try {
      await this.rpc.call(method, params)
      if (clear) {
        this.text.set('')
      }
    } catch (error) {
      this.notify.failure(error)
    }
    await this.load()
  }

  private loads = 0

  /** only the result of the latest request is used */
  private async load(): Promise<void> {
    const load = ++this.loads
    try {
      const rows = await this.rpc.call<PropertyRow[]>(`${this.model()}.properties`, { [this.attr()]: this.objectId() })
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
