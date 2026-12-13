import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop'
import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked, viewChild
} from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { Router } from '@angular/router'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatCheckboxModule } from '@angular/material/checkbox'
import { MatDividerModule } from '@angular/material/divider'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { MatMenuModule } from '@angular/material/menu'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { MatSelectModule } from '@angular/material/select'
import { Subject, debounceTime } from 'rxjs'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { PopupService } from '../core/popup.service'
import { RpcService } from '../core/rpc.service'
import { AppLink } from '../shared/app-link'
import { Autocomplete } from '../shared/autocomplete'
import { Dialogs } from '../shared/dialogs'
import { TPipe } from '../shared/t.pipe'
import { CASE_FIELDS, CaseField, filterCases, mergeCase, queryString, sortCases } from './cases'
import { PlanCaseRow } from './plan-case-row'
import { PlansApi } from './plans.api'
import { CaseRecord, PlanDetailData } from './plans.models'

type FilterField = CaseField | 'component' | 'tag'

/** The test cases of a plan */
@Component({
  selector: 'app-plan-cases',
  imports: [DragDropModule, MatButtonModule, MatCardModule, MatCheckboxModule, MatDividerModule, MatFormFieldModule,
    MatIconModule, MatInputModule, MatMenuModule, MatProgressBarModule, MatSelectModule, AppLink, Autocomplete,
    PlanCaseRow, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-cases.html',
  styleUrl: './plan-cases.scss'
})
export class PlanCases {
  readonly plan = input.required<PlanDetailData>()
  private readonly planId = computed(() => this.plan().id)

  private readonly api = inject(PlansApi)
  private readonly bootstrap = inject(BootstrapService)
  private readonly dialogs = inject(Dialogs)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly popup = inject(PopupService)
  private readonly router = inject(Router)
  private readonly rpc = inject(RpcService)

  readonly can = {
    addRun: this.bootstrap.can('testruns.add_testrun'),
    addCase: this.bootstrap.can('testcases.add_testcase'),
    changeCase: this.bootstrap.can('testcases.change_testcase'),
    removeFromPlan: this.bootstrap.can('testcases.delete_testcaseplan'),
    addToPlan: this.bootstrap.can('testcases.add_testcaseplan'),
    reorder: this.bootstrap.can('testcases.change_testcaseplan')
  }

  readonly sortFields: [CaseField | 'sortkey', string][] = [['sortkey', 'Sort key'], ...CASE_FIELDS]
  readonly filterFields: [FilterField, string][] = [...CASE_FIELDS, ['component', 'Component'], ['tag', 'Tag']]

  readonly cases = signal<CaseRecord[]>([])
  readonly loading = signal(false)
  readonly selected = signal(new Set<number>())
  readonly expanded = signal(new Set<number>())
  readonly filterField = signal<FilterField>('summary')
  readonly filterText = signal('')
  readonly sortField = signal<CaseField | 'sortkey'>('sortkey')
  readonly ascending = signal(true)
  /** not null while the cases are being reordered */
  readonly order = signal<CaseRecord[] | null>(null)
  readonly savingOrder = signal(false)
  /** result of filtering by component or tag, done by the server */
  private readonly filteredIds = signal<Set<number> | null>(null)
  private readonly newCase = signal<Option | null>(null)
  private readonly quickSearch = viewChild(Autocomplete)

  readonly confirmed = computed(() => new Set(this.plan().caseStatuses.filter(s => s.isConfirmed).map(s => s.id)))

  readonly visible = computed(() => {
    const field = this.filterField()
    const ids = this.filteredIds()
    const filtered = field === 'component' || field === 'tag'
      ? this.cases().filter(tc => !ids || ids.has(tc.id))
      : filterCases(this.cases(), field, this.filterText())
    return sortCases(filtered, this.sortField(), this.ascending())
  })

  readonly selectedIds = computed(() => this.visible().map(tc => tc.id).filter(id => this.selected().has(id)))
  readonly allSelected = computed(() => this.visible().length > 0 && this.selectedIds().length === this.visible().length)

  readonly findCases = (text: string): Promise<Option[]> => this.api.findCases(text)

  private readonly filterInput = new Subject<void>()
  private lastFilter = 0
  private lastLoad = 0

  constructor() {
    effect(() => {
      this.planId()
      untracked(() => {
        this.cases.set([])
        this.selected.set(new Set())
        this.expanded.set(new Set())
        this.order.set(null)
        void this.load()
      })
    })
    this.filterInput.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => void this.filterOnServer())
    inject(DestroyRef).onDestroy(() => this.popup.clear())
  }

  async load(): Promise<void> {
    const plan = this.planId()
    const load = ++this.lastLoad
    this.loading.set(true)
    try {
      const [sortkeys, cases] = await Promise.all([
        this.rpc.call<Record<string, number>>('TestCase.sortkeys', { plan }),
        this.rpc.call<CaseRecord[]>('TestCase.filter', { plan })
      ])
      if (load === this.lastLoad) {
        this.cases.set(cases.map(tc => ({ ...tc, sortkey: sortkeys[tc.id] })))
      }
    } catch (error) {
      this.notify.failure(error)
    } finally {
      if (load === this.lastLoad) {
        this.loading.set(false)
      }
    }
  }

  // ---- filter, selection

  setFilterField(field: FilterField): void {
    this.filterField.set(field)
    this.setFilterText('')
  }

  setFilterText(text: string): void {
    this.filterText.set(text)
    // also ignores the result of the previous request
    this.lastFilter++
    if (!text.trim()) {
      this.filteredIds.set(null)
    }
    this.filterInput.next()
  }

  private async filterOnServer(): Promise<void> {
    const field = this.filterField()
    const text = this.filterText().trim()
    if (!text || (field !== 'component' && field !== 'tag')) {
      return
    }

    const filter = ++this.lastFilter
    try {
      const cases = await this.rpc.call<CaseRecord[]>(
        'TestCase.filter', { plan: this.planId(), [`${field}__name__icontains`]: text }
      )
      if (filter === this.lastFilter) {
        this.filteredIds.set(new Set(cases.map(tc => tc.id)))
      }
    } catch (error) {
      this.notify.failure(error)
    }
  }

  toggleAll(): void {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.visible().map(tc => tc.id)))
  }

  toggleSelected(id: number): void {
    this.selected.update(ids => toggled(ids, id))
  }

  toggleExpanded(id: number): void {
    this.expanded.update(ids => toggled(ids, id))
  }

  isConfirmed(tc: CaseRecord): boolean {
    return this.confirmed().has(tc.case_status)
  }

  // ---- changes to one or more cases

  /** the selected cases unless one is given */
  private targets(id?: number): number[] {
    const ids = id === undefined ? this.selectedIds() : [id]
    if (!ids.length) {
      this.notify.error(this.i18n.t('No rows selected! Please select at least one!'))
    }
    return ids
  }

  async update(values: object, id?: number): Promise<void> {
    await this.updateCases(this.targets(id), values)
  }

  async updateUser(field: 'default_tester' | 'reviewer', id?: number): Promise<void> {
    const ids = this.targets(id)
    if (!ids.length) {
      return
    }
    const user = await this.dialogs.prompt(this.i18n.t('Enter username, email or user ID:'))
    if (user) {
      await this.updateCases(ids, { [field]: user })
    }
  }

  private async updateCases(ids: number[], values: object): Promise<void> {
    await this.forEach(ids, async id => {
      const updated = await this.rpc.call<Partial<CaseRecord>>('TestCase.update', [id, values])
      this.cases.update(cases => cases.map(tc => (tc.id === id ? mergeCase(tc, updated) : tc)))
    })
  }

  async remove(id?: number): Promise<void> {
    const ids = this.targets(id)
    if (!ids.length || !(await this.dialogs.confirm(this.i18n.t('Are you sure?')))) {
      return
    }
    await this.forEach(ids, async caseId => {
      await this.rpc.call('TestPlan.remove_case', [this.planId(), caseId])
      this.cases.update(cases => cases.filter(tc => tc.id !== caseId))
    })
  }

  private async forEach(ids: number[], action: (id: number) => Promise<void>): Promise<void> {
    const results = await Promise.allSettled(ids.map(action))
    this.reportFailures(results.filter(r => r.status === 'rejected').map(r => r.reason), ids.length)
  }

  private reportFailures(errors: unknown[], total: number): void {
    if (errors.length === 1 && total === 1) {
      this.notify.failure(errors[0])
    } else if (errors.length) {
      this.notify.error(`${this.i18n.t('Failed')}: ${errors.length} / ${total}. ${this.notify.describe(errors[0])}`)
    }
  }

  // ---- links to other pages

  cloneSelected(): void {
    const ids = this.targets()
    if (ids.length) {
      void this.router.navigate(['/cases/clone'], { queryParams: { c: ids } })
    }
  }

  newRun(): void {
    const ids = this.targets()
    if (!ids.length) {
      return
    }
    if (this.visible().some(tc => ids.includes(tc.id) && !this.isConfirmed(tc))) {
      this.notify.error(this.i18n.t('Cannot create TestRun with unconfirmed test cases'))
      return
    }
    window.location.assign(`/runs/from-plan/${this.planId()}/${queryString(ids)}`)
  }

  // ---- adding cases

  pickCase(option: Option | null): void {
    this.newCase.set(option)
  }

  async addPicked(): Promise<void> {
    const option = this.newCase()
    if (option) {
      this.newCase.set(null)
      this.quickSearch()?.clear()
      await this.addCases([option.id])
    }
  }

  advancedSearch(): void {
    this.popup.searchTestCases(ids => void this.addCases(ids))
  }

  private async addCases(ids: number[]): Promise<void> {
    const existing = new Set(this.cases().map(tc => tc.id))
    const newIds = ids.filter(id => !existing.has(id))
    const errors: unknown[] = []

    // not in parallel because every new case is added after the last one
    for (const id of newIds) {
      try {
        await this.rpc.call('TestPlan.add_case', [this.planId(), id])
      } catch (error) {
        errors.push(error)
      }
    }
    this.reportFailures(errors, newIds.length)
    if (newIds.length) {
      await this.load()
    }
  }

  // ---- manual sorting

  startOrdering(): void {
    this.setFilterText('')
    this.expanded.set(new Set())
    this.order.set(sortCases(this.cases(), 'sortkey', true))
  }

  cancelOrdering(): void {
    this.order.set(null)
  }

  drop(event: CdkDragDrop<unknown>): void {
    const order = [...this.order() ?? []]
    moveItemInArray(order, event.previousIndex, event.currentIndex)
    this.order.set(order)
  }

  async saveOrder(): Promise<void> {
    const ids = (this.order() ?? []).map(tc => tc.id)
    const before = sortCases(this.cases(), 'sortkey', true).map(tc => tc.id)

    if (ids.join() !== before.join()) {
      this.savingOrder.set(true)
      try {
        for (const [index, id] of ids.entries()) {
          await this.rpc.call('TestPlan.update_case_order', [this.planId(), id, index * 10])
        }
      } catch (error) {
        this.notify.failure(error)
      }
      this.savingOrder.set(false)
      await this.load()
    }

    this.sortField.set('sortkey')
    this.ascending.set(true)
    this.order.set(null)
  }
}

function toggled(values: Set<number>, value: number): Set<number> {
  const result = new Set(values)
  if (!result.delete(value)) {
    result.add(value)
  }
  return result
}
