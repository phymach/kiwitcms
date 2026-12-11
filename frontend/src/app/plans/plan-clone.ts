import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core'
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { MatSelectModule } from '@angular/material/select'
import { MatSlideToggleModule } from '@angular/material/slide-toggle'
import { ActivatedRoute, Router } from '@angular/router'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { PopupService, addProductUrl, addVersionUrl } from '../core/popup.service'
import { RpcService } from '../core/rpc.service'
import { ErrorPage } from '../errors/error-page'
import { errorStatus } from '../errors/status'
import { TPipe } from '../shared/t.pipe'
import { CloneValues, PlanCloner } from './plan-cloner'
import { PlansApi } from './plans.api'
import { CloneData, CloneRow } from './plans.models'

function rowForm(row: CloneRow) {
  return new FormGroup({
    name: new FormControl(row.cloneName, { nonNullable: true, validators: Validators.required }),
    product: new FormControl(row.product, { nonNullable: true, validators: Validators.required }),
    version: new FormControl<number | null>(row.version, Validators.required),
    copyTestCases: new FormControl(false, { nonNullable: true }),
    isParent: new FormControl(false, { nonNullable: true })
  })
}

type RowForm = ReturnType<typeof rowForm>

@Component({
  selector: 'app-plan-clone',
  imports: [ReactiveFormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatProgressBarModule, MatSelectModule, MatSlideToggleModule, ErrorPage, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-clone.html'
})
export class PlanClone implements OnInit {
  /** from the URL */
  readonly id = input.required<string>()

  readonly data = signal<CloneData | null>(null)
  readonly status = signal(0)
  readonly busy = signal(false)
  readonly rows = signal<{ row: CloneRow, form: RowForm }[]>([])
  readonly errors = signal<Record<number, string>>({})
  readonly done = signal(new Set<number>())
  readonly products = signal<Option[]>([])
  readonly versions = signal<Record<number, Option[]>>({})

  private readonly bootstrap = inject(BootstrapService)
  readonly canAddProduct = this.bootstrap.can('management.add_product')
  readonly canAddVersion = this.bootstrap.can('management.add_version')

  private readonly api = inject(PlansApi)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)
  private readonly popup = inject(PopupService)
  private readonly route = inject(ActivatedRoute)
  private readonly router = inject(Router)
  private readonly rpc = inject(RpcService)
  private cloner!: PlanCloner

  constructor() {
    inject(DestroyRef).onDestroy(() => this.popup.clear())
  }

  async ngOnInit(): Promise<void> {
    this.page.setTitle(this.i18n.t('Clone TestPlan'))
    const query = this.route.snapshot.queryParamMap
    try {
      const data = await this.api.cloneData(Number(this.id()), query.getAll('p'), query.get('tree'))
      this.products.set(data.products)
      this.versions.set(data.versions)
      this.rows.set(data.rows.map(row => ({ row, form: rowForm(row) })))
      this.cloner = this.createCloner(data)
      this.data.set(data)
    } catch (error) {
      this.status.set(errorStatus(error))
    }
  }

  versionsOf(form: RowForm): Option[] {
    return this.versions()[form.controls.product.value] ?? []
  }

  onProductChange(form: RowForm): void {
    form.controls.version.setValue(this.versionsOf(form)[0]?.id ?? null)
  }

  addProduct(id: number, form: RowForm): void {
    this.popup.addRelated(`id_product_${id}`, addProductUrl(), (product, name) => {
      this.products.update(products => [...products, { id: product, name }])
      form.controls.product.setValue(product)
      this.onProductChange(form)
    })
  }

  addVersion(id: number, form: RowForm): void {
    const product = form.controls.product.value
    this.popup.addRelated(`id_version_${id}`, addVersionUrl(product), (version, name) => {
      this.versions.update(versions => ({ ...versions, [product]: [...versions[product] ?? [], { id: version, name }] }))
      if (form.controls.product.value === product) {
        form.controls.version.setValue(version)
      }
    })
  }

  async clone(): Promise<void> {
    const invalid = this.rows().filter(({ form }) => form.invalid)
    invalid.forEach(({ form }) => form.markAllAsTouched())
    if (invalid.length || this.busy()) {
      return
    }

    this.busy.set(true)
    try {
      const url = await this.cloner.run(id => this.values(id))
      if (url) {
        await this.router.navigateByUrl(url)
      }
    } finally {
      this.busy.set(false)
    }
  }

  private values(id: number): CloneValues {
    const form = this.rows().find(({ row }) => row.id === id)?.form as RowForm
    const { name, product, version, copyTestCases, isParent } = form.getRawValue()
    return {
      name, product, version: version as number, copy_testcases: copyTestCases,
      ...(isParent ? { parent: id } : {})
    }
  }

  private createCloner(data: CloneData): PlanCloner {
    return new PlanCloner(data.isTree, data.rows, {
      clone: async (id, values) => {
        const clone = await this.rpc.call<{ id: number }>('TestPlan.clone', [id, values])
        this.done.update(ids => new Set(ids).add(id))
        // already exists so changes will not be taken into account
        this.rows().find(({ row }) => row.id === id)?.form.disable()
        return clone.id
      },
      setParent: async (id, parent) => {
        await this.rpc.call('TestPlan.update', [id, { parent }])
      },
      failed: (id, error) => {
        this.errors.update(errors => ({ ...errors, [id]: error === null ? '' : this.notify.describe(error) }))
      }
    })
  }
}
