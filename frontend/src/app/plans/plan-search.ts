import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { FormBuilder, ReactiveFormsModule } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatExpansionModule } from '@angular/material/expansion'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { MatSelectModule } from '@angular/material/select'
import { MatSlideToggleModule } from '@angular/material/slide-toggle'
import { ActivatedRoute, Router } from '@angular/router'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { RpcService } from '../core/rpc.service'
import { DataTable } from '../shared/data-table'
import { formatDate } from '../shared/files'
import { Column } from '../shared/table-model'
import { TPipe } from '../shared/t.pipe'
import { PlansApi } from './plans.api'
import { PlanRecord, SearchOptions } from './plans.models'
import { SearchForm, formFromUrl, formToRpc, formToUrl } from './search-query'

interface Row extends PlanRecord {
  tags: string[]
}

@Component({
  selector: 'app-plan-search',
  imports: [ReactiveFormsModule, MatButtonModule, MatExpansionModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatSelectModule, MatSlideToggleModule, DataTable, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-search.html',
  styles: 'mat-expansion-panel { margin-bottom: 16px; } form { padding-top: 8px; }'
})
export class PlanSearch {
  private readonly api = inject(PlansApi)
  private readonly rpc = inject(RpcService)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly router = inject(Router)
  private readonly route = inject(ActivatedRoute)

  readonly canClone = inject(BootstrapService).can('testplans.add_testplan')
  readonly form = inject(FormBuilder).nonNullable.group(formFromUrl(this.route.snapshot.queryParamMap))
  readonly options = signal<SearchOptions>({ products: [], types: [], versions: [] })
  readonly rows = signal<Row[]>([])
  readonly loading = signal(false)
  readonly title = this.i18n.t('Search Test Plans')
  readonly table = viewChild.required<DataTable<Row>>(DataTable)

  private readonly shownChildren = computed(() => {
    const result = new Map<number, number>()
    for (const { parent } of this.rows()) {
      if (parent !== null) {
        result.set(parent, (result.get(parent) ?? 0) + 1)
      }
    }
    return result
  })

  readonly columns: Column<Row>[] = [
    { key: 'id', label: this.i18n.t('ID'), text: row => String(row.id), sortBy: row => row.id },
    {
      key: 'name',
      label: this.i18n.t('Test plan'),
      text: row => row.name,
      link: row => `/plan/${row.id}/`,
      strike: row => !row.is_active,
      warning: row => row.children__count > (this.shownChildren().get(row.id) ?? 0)
        ? this.i18n.t('Some child test plans do not match search criteria')
        : ''
    },
    { key: 'create_date', label: this.i18n.t('Created on'), text: row => formatDate(row.create_date) },
    { key: 'product', label: this.i18n.t('Product'), text: row => row.product__name },
    { key: 'version', label: this.i18n.t('Version'), text: row => row.product_version__value },
    { key: 'type', label: this.i18n.t('Type'), text: row => row.type__name },
    { key: 'author', label: this.i18n.t('Author'), text: row => row.author__username },
    { key: 'tags', label: this.i18n.t('Tags'), text: row => row.tags.join(', ') }
  ]

  private lastSearch = 0
  private lastUrl = ''

  constructor() {
    inject(PageService).setTitle(this.title)

    // also when the URL changes while this page is shown
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const form = formFromUrl(params)
      if (JSON.stringify(form) !== this.lastUrl) {
        this.form.setValue(form, { emitEvent: false })
        void this.loadOptions(form.product)
        void this.search()
      }
    })

    this.form.controls.product.valueChanges.pipe(takeUntilDestroyed()).subscribe(product => {
      this.form.controls.product_version.setValue('')
      void this.loadOptions(product)
    })
  }

  id(option: Option): string {
    return String(option.id)
  }

  submit(): void {
    const form = this.form.getRawValue()
    this.lastUrl = JSON.stringify(form)
    void this.router.navigate([], {
      relativeTo: this.route, queryParams: formToUrl(form), queryParamsHandling: 'merge', replaceUrl: true
    })
    void this.search()
  }

  clone(): void {
    const [first, ...others] = this.table().selectedIds()
    if (first === undefined) {
      this.notify.error(this.i18n.t('No rows selected! Please select at least one!'))
      return
    }
    void this.router.navigate(['/plan', first, 'clone'], { queryParams: { p: others } })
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
    const form: SearchForm = this.form.getRawValue()
    const search = ++this.lastSearch
    this.lastUrl = JSON.stringify(form)
    this.loading.set(true)

    try {
      const plans = await this.rpc.call<PlanRecord[]>('TestPlan.filter', formToRpc(form))
      const tags = await this.loadTags(plans)
      // ignore the results of a previous search
      if (search === this.lastSearch) {
        this.rows.set(plans.map(plan => ({ ...plan, tags: [...tags.get(plan.id) ?? []] })))
      }
    } catch (error) {
      this.notify.failure(error)
    } finally {
      if (search === this.lastSearch) {
        this.loading.set(false)
      }
    }
  }

  private async loadTags(plans: PlanRecord[]): Promise<Map<number, Set<string>>> {
    const result = new Map<number, Set<string>>()
    if (!plans.length) {
      return result
    }

    const tags = await this.rpc.call<{ name: string, plan: number }[]>('Tag.filter', { plan__in: plans.map(plan => plan.id) })
    for (const { name, plan } of tags) {
      result.set(plan, (result.get(plan) ?? new Set()).add(name))
    }
    return result
  }
}
