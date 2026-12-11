import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { MatTableModule } from '@angular/material/table'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { PlansApi } from '../plans/plans.api'
import { AppLink } from '../shared/app-link'
import { Autocomplete } from '../shared/autocomplete'
import { Dialogs } from '../shared/dialogs'
import { TPipe } from '../shared/t.pipe'

/** TestPlan.filter */
export interface CasePlanRow {
  id: number
  name: string
  author__username: string
  type__name: string
  product__name: string
}

/** a plan which is in the list already can't be added again */
export function canAddPlan(planId: number, current: { id: number }[]): boolean {
  return !current.some(plan => plan.id === planId)
}

@Component({
  selector: 'app-case-plans',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatTableModule, AppLink, Autocomplete, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Test plans' | t }}</h2>
        <div class="scroll">
          <table class="plans">
            <thead>
              <tr>
                <th>{{ 'ID' | t }}</th>
                <th>{{ 'Name' | t }}</th>
                <th>{{ 'Author' | t }}</th>
                <th>{{ 'Type' | t }}</th>
                <th>{{ 'Product' | t }}</th>
                @if (canRemove()) { <th></th> }
              </tr>
            </thead>
            <tbody>
              @for (plan of rows(); track plan.id) {
                <tr>
                  <td>{{ plan.id }}</td>
                  <td><a [appLink]="'/plan/' + plan.id + '/'">{{ plan.name }}</a></td>
                  <td>{{ plan.author__username }}</td>
                  <td>{{ plan.type__name }}</td>
                  <td>{{ plan.product__name }}</td>
                  @if (canRemove()) {
                    <td>
                      <button matIconButton type="button" (click)="remove(plan)" [title]="'Delete' | t"
                        [attr.aria-label]="('Delete' | t) + ' TP-' + plan.id"><mat-icon>delete</mat-icon></button>
                    </td>
                  }
                </tr>
              } @empty {
                <tr><td [attr.colspan]="canRemove() ? 6 : 5" class="muted">{{ 'No records found' | t }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        @if (canAdd()) {
          <div class="add no-print">
            <app-autocomplete [label]="'Test plans' | t" [search]="search" [minLength]="1"
              (picked)="selected.set($event)" (typed)="selected.set(null)" />
            <button matIconButton type="button" (click)="add()" [disabled]="!canSubmit()"
              [attr.aria-label]="'Add' | t" [title]="'Add' | t"><mat-icon>add</mat-icon></button>
          </div>
        }
      </mat-card-content>
    </mat-card>`,
  styles: `
    .scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #eef2ee; }
    .add { display: flex; align-items: center; margin-top: 12px; app-autocomplete { flex: 1; } }`
})
export class CasePlans {
  readonly caseId = input.required<number>()
  readonly canAdd = input(false)
  readonly canRemove = input(false)

  readonly rows = signal<CasePlanRow[]>([])
  /** chosen in the suggestions, waits for the add button */
  readonly selected = signal<Option | null>(null)

  /** a plan which is listed already can't be added again */
  readonly canSubmit = computed(() => {
    const plan = this.selected()
    return !!plan && canAddPlan(plan.id, this.rows())
  })

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)
  private readonly dialogs = inject(Dialogs)
  private readonly i18n = inject(I18nService)
  private readonly plansApi = inject(PlansApi)
  private readonly autocomplete = viewChild(Autocomplete)
  private loads = 0

  readonly search = (text: string): Promise<Option[]> => this.plansApi.findPlans(text)

  constructor() {
    effect(() => {
      const caseId = this.caseId()
      untracked(() => {
        this.rows.set([])
        this.selected.set(null)
        void this.load(caseId)
      })
    })
  }

  async add(): Promise<void> {
    const plan = this.selected()
    if (!plan) {
      return
    }
    if (canAddPlan(plan.id, this.rows())) {
      try {
        await this.rpc.call('TestPlan.add_case', [plan.id, this.caseId()])
      } catch (error) {
        this.notify.failure(error)
        return
      }
      await this.load(this.caseId())
    }
    this.selected.set(null)
    this.autocomplete()?.clear()
  }

  async remove(plan: { id: number }): Promise<void> {
    if (!(await this.dialogs.confirm(this.i18n.t('Are you sure?')))) {
      return
    }
    try {
      await this.rpc.call('TestPlan.remove_case', [plan.id, this.caseId()])
    } catch (error) {
      this.notify.failure(error)
    }
    await this.load(this.caseId())
  }

  /** only the result of the latest request is used */
  private async load(caseId: number): Promise<void> {
    const load = ++this.loads
    try {
      const rows = await this.rpc.call<CasePlanRow[]>('TestPlan.filter', { cases: caseId })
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
