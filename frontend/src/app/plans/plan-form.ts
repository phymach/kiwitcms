import { HttpErrorResponse } from '@angular/common/http'
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core'
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatIconModule } from '@angular/material/icon'
import { MatInputModule } from '@angular/material/input'
import { MatSelectModule } from '@angular/material/select'
import { MatSlideToggleModule } from '@angular/material/slide-toggle'
import { Router } from '@angular/router'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { PopupService, addProductUrl, addVersionUrl } from '../core/popup.service'
import { ErrorPage } from '../errors/error-page'
import { errorStatus } from '../errors/status'
import { AppLink } from '../shared/app-link'
import { Autocomplete } from '../shared/autocomplete'
import { MarkdownEditor } from '../shared/markdown-editor'
import { TPipe } from '../shared/t.pipe'
import { PlansApi } from './plans.api'
import { PlanFormData } from './plans.models'
import { HasUnsavedChanges } from '../core/unsaved.guard'

@Component({
  selector: 'app-plan-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatSelectModule, MatSlideToggleModule, AppLink, Autocomplete, ErrorPage, MarkdownEditor, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-form.html',
  styleUrl: './plan-form.scss',
  host: { '(window:beforeunload)': 'onUnload($event)' }
})
export class PlanForm implements OnInit, HasUnsavedChanges {
  /** from the URL, missing when creating a new plan */
  readonly id = input<string>()

  readonly data = signal<PlanFormData | null>(null)
  readonly status = signal(0)
  readonly saving = signal(false)
  readonly products = signal<Option[]>([])
  readonly versions = signal<Option[]>([])
  readonly parentName = signal('')
  /** errors which don't belong to a field */
  readonly errors = signal<string[]>([])

  private readonly fb = inject(FormBuilder).nonNullable
  readonly form = this.fb.group({
    name: ['', Validators.required],
    product: [null as number | null, Validators.required],
    product_version: [null as number | null, Validators.required],
    type: [null as number | null, Validators.required],
    parent: [null as number | null],
    extra_link: [''],
    text: [''],
    is_active: [true]
  })
  readonly notifyForm = this.fb.group({
    auto_to_plan_author: [true],
    auto_to_case_owner: [true],
    auto_to_case_default_tester: [true],
    notify_on_plan_update: [true],
    notify_on_case_update: [true]
  })

  readonly autosaveId = window.location.pathname
  private readonly bootstrap = inject(BootstrapService)
  readonly canAddProduct = this.bootstrap.can('management.add_product')
  readonly canAddVersion = this.bootstrap.can('management.add_version')

  private readonly api = inject(PlansApi)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)
  private readonly popup = inject(PopupService)
  private readonly router = inject(Router)
  private saved = false

  readonly findPlans = async (text: string): Promise<Option[]> =>
    (await this.api.findPlans(text)).filter(plan => plan.id !== this.planId())

  constructor() {
    inject(DestroyRef).onDestroy(() => this.popup.clear())
  }

  async ngOnInit(): Promise<void> {
    this.page.setTitle(this.i18n.t(this.id() ? 'Edit TestPlan' : 'Create new TestPlan'))

    try {
      const data = await this.api.form(this.planId())
      this.products.set(data.products)
      this.versions.set(data.versions)
      this.form.reset(data.values)
      this.notifyForm.reset(data.notify)
      this.parentName.set(data.parentName === null ? '' : `TP-${data.values.parent}: ${data.parentName}`)
      this.data.set(data)
    } catch (error) {
      this.status.set(errorStatus(error))
    }
  }

  planId(): number | null {
    const id = this.id()
    return id ? Number(id) : null
  }

  cancelUrl(): string {
    return this.id() ? `/plan/${this.id()}/` : '/plan/search/'
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && (this.form.dirty || this.notifyForm.dirty)
  }

  onUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault()
    }
  }

  async onProductChange(): Promise<void> {
    const { product, product_version: version } = this.form.controls
    version.setValue(null)
    this.versions.set([])
    if (product.value === null) {
      return
    }

    const selected = product.value
    try {
      const versions = await this.api.versions(selected)
      if (selected === product.value) {
        this.versions.set(versions)
        version.setValue(versions[0]?.id ?? null)
      }
    } catch (error) {
      this.notify.failure(error)
    }
  }

  onText(text: string): void {
    this.setValue(this.form.controls.text, text)
  }

  onParent(parent: Option | null): void {
    this.setValue(this.form.controls.parent, parent?.id ?? null)
    this.parentName.set(parent?.name ?? '')
  }

  /** typing invalidates the selected plan */
  onParentTyped(text: string): void {
    const parent = this.form.controls.parent
    this.setValue(parent, null)
    if (text.trim()) {
      parent.setErrors({ server: this.i18n.t('Select a test plan from the list') })
    }
  }

  addProduct(): void {
    this.popup.addRelated('id_product', addProductUrl(), (id, name) => {
      this.products.update(products => [...products, { id, name }])
      this.setValue(this.form.controls.product, id)
      void this.onProductChange()
    })
  }

  addVersion(): void {
    const product = this.form.value.product
    if (!product) {
      return
    }
    this.popup.addRelated('id_version', addVersionUrl(product), (id, name) => {
      this.versions.update(versions => [...versions, { id, name }])
      this.setValue(this.form.controls.product_version, id)
    })
  }

  async save(): Promise<void> {
    this.errors.set([])
    this.form.markAllAsTouched()
    if (this.form.invalid || this.saving()) {
      return
    }

    this.saving.set(true)
    try {
      const { id } = await this.api.save(this.planId(), this.form.getRawValue(), this.notifyForm.getRawValue())
      this.saved = true
      await this.router.navigateByUrl(`/plan/${id}/`)
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 400 && error.error?.errors) {
        this.showErrors(error.error.errors)
      } else {
        this.notify.failure(error)
      }
    } finally {
      this.saving.set(false)
    }
  }

  private showErrors(errors: Record<string, string[]>): void {
    const others: string[] = []
    for (const [field, messages] of Object.entries(errors)) {
      const control = this.form.get(field)
      if (control) {
        // disappears as soon as the value is changed
        control.setErrors({ server: messages.join(' ') })
        control.markAsTouched()
      } else {
        others.push(...messages)
      }
    }
    this.errors.set(others)
  }

  private setValue<T>(control: FormControl<T>, value: T): void {
    control.setValue(value)
    control.markAsDirty()
  }
}
