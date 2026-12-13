import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatExpansionModule } from '@angular/material/expansion'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { MatRadioModule } from '@angular/material/radio'
import { MatSelectModule } from '@angular/material/select'
import { MatSlideToggleModule } from '@angular/material/slide-toggle'
import { ActivatedRoute, Router } from '@angular/router'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { sendToOpener } from '../core/popup.service'
import { RpcService } from '../core/rpc.service'
import { DataTable } from '../shared/data-table'
import { formatDate } from '../shared/files'
import { Column } from '../shared/table-model'
import { TPipe } from '../shared/t.pipe'
import { CaseSearchForm, formFromUrl, formToRpc, formToUrl } from './case-search-query'
import { CasesApi } from './cases.api'
import { CaseSearchOptions, CaseSearchRecord } from './cases.models'

interface Row extends CaseSearchRecord {
  parent: null
  tags: string[]
  components: string[]
}

/** Identifies a search, independent of the order of the fields and of how the URL writes them */
function searchKey(form: CaseSearchForm): string {
  return JSON.stringify(formToUrl(form))
}

function control<T>(value: T): FormControl<T> {
  return new FormControl<T>(value, { nonNullable: true })
}

@Component({
  selector: 'app-case-search',
  imports: [ReactiveFormsModule, MatButtonModule, MatExpansionModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatRadioModule, MatSelectModule, MatSlideToggleModule, DataTable, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-search.html',
  styles: 'mat-expansion-panel { margin-bottom: 16px; } form { padding-top: 8px; }'
})
export class CaseSearch {
  private readonly api = inject(CasesApi)
  private readonly rpc = inject(RpcService)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly router = inject(Router)
  private readonly route = inject(ActivatedRoute)

  private readonly initial = formFromUrl(this.route.snapshot.queryParamMap)
  readonly form = new FormGroup({
    summary: control(this.initial.summary),
    before: control(this.initial.before),
    after: control(this.initial.after),
    is_automated: control(this.initial.is_automated),
    product: control(this.initial.product),
    include_product: control(this.initial.include_product),
    category: control(this.initial.category),
    component: control(this.initial.component),
    plan: control(this.initial.plan),
    include_child_tps: control(this.initial.include_child_tps),
    priority: control(this.initial.priority),
    case_status: control(this.initial.case_status),
    author: control(this.initial.author),
    default_tester: control(this.initial.default_tester),
    text: control(this.initial.text),
    tag: control(this.initial.tag),
    run: control(this.initial.run)
  })
  readonly options = signal<CaseSearchOptions>({
    products: [], priorities: [], statuses: [], categories: [], components: [], plans: []
  })
  readonly rows = signal<Row[]>([])
  readonly loading = signal(false)
  /** the page is shown in a popup window which lets the user select test cases */
  readonly allowSelect = this.route.snapshot.queryParamMap.has('allow_select')
  readonly title = this.i18n.t('Search Test Cases')
  readonly table = viewChild.required<DataTable<Row>>(DataTable)

  readonly columns: Column<Row>[] = [
    { key: 'id', label: this.i18n.t('ID'), text: row => String(row.id), sortBy: row => row.id },
    { key: 'summary', label: this.i18n.t('Summary'), text: row => row.summary, link: row => `/case/${row.id}/` },
    { key: 'create_date', label: this.i18n.t('Created on'), text: row => formatDate(row.create_date) },
    { key: 'history_date', label: this.i18n.t('Last modified'), text: row => formatDate(row.history_date) },
    { key: 'category', label: this.i18n.t('Category'), text: row => row.category__name },
    { key: 'component', label: this.i18n.t('Component'), text: row => row.components.join(', ') },
    { key: 'priority', label: this.i18n.t('Priority'), text: row => row.priority__value },
    { key: 'status', label: this.i18n.t('Status'), text: row => row.case_status__name },
    { key: 'automated', label: this.i18n.t('Automated'), text: row => this.i18n.t(row.is_automated ? 'Yes' : 'No') },
    { key: 'author', label: this.i18n.t('Author'), text: row => row.author__username },
    { key: 'default_tester', label: this.i18n.t('Default tester'), text: row => row.default_tester__username ?? '' },
    { key: 'tags', label: this.i18n.t('Tags'), text: row => row.tags.join(', ') }
  ]

  private lastSearch = 0
  private lastSearchKey = ''
  /** never rejects */
  private optionsLoaded: Promise<void> = Promise.resolve()

  constructor() {
    inject(PageService).setTitle(this.title)

    // also when the URL changes while this page is shown
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const form = formFromUrl(params)
      if (searchKey(form) !== this.lastSearchKey) {
        this.form.setValue(form, { emitEvent: false })
        this.optionsLoaded = this.loadOptions(form.product)
        void this.search()
      }
    })

    this.form.controls.product.valueChanges.pipe(takeUntilDestroyed()).subscribe(product => {
      this.form.patchValue({ category: '', component: '', plan: [] })
      this.optionsLoaded = this.loadOptions(product)
    })
  }

  id(option: Option): string {
    return String(option.id)
  }

  submit(): void {
    const form = this.form.getRawValue()
    this.lastSearchKey = searchKey(form)
    void this.router.navigate([], {
      relativeTo: this.route, queryParams: formToUrl(form), queryParamsHandling: 'merge', replaceUrl: true
    })
    void this.search()
  }

  select(): void {
    if (!sendToOpener(this.table().selectedIds())) {
      this.notify.error(this.i18n.t('The page which opened this window is not available'))
    }
  }

  private async loadOptions(product: string): Promise<void> {
    try {
      const options = await this.api.searchOptions(product)
      if (product === this.form.getRawValue().product) {
        this.options.set(options)
      }
    } catch (error) {
      this.notify.failure(error)
    }
  }

  private async search(): Promise<void> {
    const form: CaseSearchForm = this.form.getRawValue()
    const search = ++this.lastSearch
    this.lastSearchKey = searchKey(form)
    this.loading.set(true)

    try {
      // the child plans are known only when the options are there
      if (form.include_child_tps && form.plan.length) {
        await this.optionsLoaded
      }
      const cases = search === this.lastSearch
        ? await this.rpc.call<CaseSearchRecord[]>('TestCase.filter', formToRpc(form, this.options().plans))
        : []
      const names = search === this.lastSearch ? await this.loadNames(cases) : null
      // ignore the results of a previous search
      if (names && search === this.lastSearch) {
        this.rows.set(cases.map(item => ({
          ...item,
          parent: null,
          tags: [...names.tags.get(item.id) ?? []],
          components: [...names.components.get(item.id) ?? []]
        })))
      }
    } catch (error) {
      if (search === this.lastSearch) {
        this.notify.failure(error)
      }
    } finally {
      if (search === this.lastSearch) {
        this.loading.set(false)
      }
    }
  }

  private async loadNames(cases: CaseSearchRecord[]) {
    const tags = new Map<number, Set<string>>()
    const components = new Map<number, Set<string>>()
    if (!cases.length) {
      return { tags, components }
    }

    const ids = cases.map(item => item.id)
    const [tagList, componentList] = await Promise.all([
      this.rpc.call<{ name: string, case: number }[]>('Tag.filter', { case__in: ids }),
      this.rpc.call<{ name: string, cases: number }[]>('Component.filter', { cases__in: ids })
    ])
    for (const { name, case: id } of tagList) {
      tags.set(id, (tags.get(id) ?? new Set()).add(name))
    }
    for (const { name, cases: id } of componentList) {
      components.set(id, (components.get(id) ?? new Set()).add(name))
    }
    return { tags, components }
  }
}
