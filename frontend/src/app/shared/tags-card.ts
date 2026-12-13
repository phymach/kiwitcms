import { ChangeDetectionStrategy, Component, effect, inject, input, signal, viewChild } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { MatChipsModule } from '@angular/material/chips'
import { NotifyService } from '../core/notify.service'
import { Option } from '../core/models'
import { RpcService } from '../core/rpc.service'
import { Autocomplete } from './autocomplete'
import { TPipe } from './t.pipe'

/** Tags are repeated for every test plan, case, run, etc. which uses them */
export function uniqueTags(tags: Option[]): Option[] {
  return [...new Map(tags.map(tag => [tag.id, tag])).values()].sort((a, b) => a.name.localeCompare(b.name))
}

@Component({
  selector: 'app-tags-card',
  imports: [MatButtonModule, MatCardModule, MatChipsModule, MatIconModule, Autocomplete, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Tags' | t }}</h2>
        <mat-chip-set>
          @for (tag of tags(); track tag.id) {
            <mat-chip [removable]="canRemove()" (removed)="remove(tag)">
              {{ tag.name }}
              @if (canRemove()) {
                <button matChipRemove type="button" [attr.aria-label]="('Delete' | t) + ' ' + tag.name"><mat-icon>cancel</mat-icon></button>
              }
            </mat-chip>
          } @empty {
            <span class="muted">{{ 'No records found' | t }}</span>
          }
        </mat-chip-set>
        @if (canAdd()) {
          <div class="add no-print">
            <app-autocomplete [label]="'Tag' | t" [search]="search" [minLength]="3" (picked)="add($event.name)" (entered)="add($event)" />
            <button matIconButton type="button" (click)="add(input().text())" [attr.aria-label]="'Add' | t" [title]="'Add' | t">
              <mat-icon>add</mat-icon>
            </button>
          </div>
        }
      </mat-card-content>
    </mat-card>`,
  styles: '.add { display: flex; align-items: center; margin-top: 12px; app-autocomplete { flex: 1; } }'
})
export class TagsCard {
  /** the RPC methods <model>.add_tag and <model>.remove_tag must exist */
  readonly model = input.required<string>()
  readonly objectId = input.required<number>()
  /** argument of Tag.filter */
  readonly query = input.required<object>()
  readonly canAdd = input(false)
  readonly canRemove = input(false)

  readonly tags = signal<Option[]>([])
  readonly input = viewChild.required(Autocomplete)

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)

  readonly search = async (text: string): Promise<Option[]> =>
    uniqueTags(await this.rpc.call<Option[]>('Tag.filter', { name__icontains: text }))

  constructor() {
    effect(() => void this.load(this.query()))
  }

  async add(name: string): Promise<void> {
    name = name.trim()
    if (!name) {
      return
    }
    try {
      await this.rpc.call(`${this.model()}.add_tag`, [this.objectId(), name])
      this.input().clear()
      await this.load(this.query())
    } catch (error) {
      this.notify.failure(error)
    }
  }

  async remove(tag: Option): Promise<void> {
    try {
      await this.rpc.call(`${this.model()}.remove_tag`, [this.objectId(), tag.name])
    } catch (error) {
      this.notify.failure(error)
    }
    await this.load(this.query())
  }

  private async load(query: object): Promise<void> {
    try {
      this.tags.set(uniqueTags(await this.rpc.call<Option[]>('Tag.filter', query)))
    } catch (error) {
      this.notify.failure(error)
    }
  }
}
