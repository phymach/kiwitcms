import { HttpErrorResponse } from '@angular/common/http'
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal, viewChild } from '@angular/core'
import { AbstractControl, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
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
import { PopupService, addCategoryUrl, addProductUrl, addTemplateUrl } from '../core/popup.service'
import { HasUnsavedChanges } from '../core/unsaved.guard'
import { ErrorPage } from '../errors/error-page'
import { errorStatus } from '../errors/status'
import { PlansApi } from '../plans/plans.api'
import { AppLink } from '../shared/app-link'
import { Autocomplete } from '../shared/autocomplete'
import { DurationInput } from '../shared/duration'
import { MarkdownEditor } from '../shared/markdown-editor'
import { TPipe } from '../shared/t.pipe'
import { CasesApi } from './cases.api'
import { CaseFormData } from './cases.models'

/**
 * Gives the errors of the server to the forms which have the field.
 * @returns the messages which don't belong to any field
 */
export function assignErrors(errors: Record<string, string[]>, forms: AbstractControl[]): string[] {
  const others: string[] = []
  for (const [field, messages] of Object.entries(errors)) {
    const control = forms.map(form => form.get(field)).find(found => found !== null)
    if (control) {
      // disappears as soon as the value is changed
      control.setErrors({ server: messages.join(' ') })
      control.markAsTouched()
    } else {
      others.push(...messages)
    }
  }
  return others
}

export function cancelUrl(id: string | undefined, fromPlan: Option | null): string {
  if (id) {
    return `/case/${id}/`
  }
  return fromPlan ? `/plan/${fromPlan.id}/` : '/'
}

@Component({
  selector: 'app-case-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatSelectModule, MatSlideToggleModule, AppLink, Autocomplete, DurationInput, ErrorPage, MarkdownEditor, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-form.html',
  styleUrl: './case-form.scss',
  host: { '(window:beforeunload)': 'onUnload($event)' }
})
export class CaseForm implements OnInit, HasUnsavedChanges {
  /** from the URL, missing when creating a new case */
  readonly id = input<string>()

  readonly data = signal<CaseFormData | null>(null)
  readonly status = signal(0)
  readonly saving = signal(false)
  readonly products = signal<Option[]>([])
  readonly categories = signal<Option[]>([])
  readonly templates = signal<CaseFormData['templates']>([])
  /** errors which don't belong to a field */
  readonly errors = signal<string[]>([])
  readonly cancel = computed(() => cancelUrl(this.id(), this.data()?.fromPlan ?? null))

  private readonly fb = inject(FormBuilder).nonNullable
  readonly form = this.fb.group({
    summary: ['', Validators.required],
    default_tester: [''],
    product: [null as number | null, Validators.required],
    category: [null as number | null, Validators.required],
    case_status: [null as number | null, Validators.required],
    priority: [null as number | null, Validators.required],
    is_automated: [false],
    setup_duration: [null as number | null],
    testing_duration: [null as number | null],
    text: [''],
    script: [''],
    arguments: [''],
    requirement: [''],
    extra_link: [''],
    notes: ['']
  })
  readonly notifyForm = this.fb.group({
    notify_on_case_update: [true],
    notify_on_case_delete: [true],
    auto_to_case_author: [true],
    auto_to_case_tester: [true],
    auto_to_run_manager: [true],
    auto_to_run_tester: [true],
    auto_to_execution_assignee: [true],
    cc_list: ['']
  })

  readonly autosaveId = window.location.pathname
  private readonly bootstrap = inject(BootstrapService)
  readonly canAddProduct = this.bootstrap.can('management.add_product')
  readonly canAddCategory = this.bootstrap.can('testcases.add_category')
  readonly canAddTemplate = this.bootstrap.can('testcases.add_template')

  private readonly api = inject(CasesApi)
  private readonly plans = inject(PlansApi)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)
  private readonly popup = inject(PopupService)
  private readonly router = inject(Router)
  private readonly editor = viewChild<{ setValue(text: string): void }>('editor')
  private readonly summaryBox = viewChild<Autocomplete>('summaryBox')
  private saved = false
  /** the plan which the new case is added to, from the URL */
  private readonly fromPlan = inject(ActivatedRoute).snapshot.queryParamMap.get('from_plan')

  readonly findCases = (text: string): Promise<Option[]> => this.plans.findCases(text)

  constructor() {
    inject(DestroyRef).onDestroy(() => this.popup.clear())
  }

  async ngOnInit(): Promise<void> {
    this.page.setTitle(this.i18n.t(this.id() ? 'Edit TestCase' : 'New Test Case'))

    try {
      const data = await this.api.form(this.caseId(), this.fromPlan)
      this.products.set(data.products)
      this.categories.set(data.categories)
      this.templates.set(data.templates)
      this.form.reset(data.values)
      this.notifyForm.reset(data.notify)
      this.data.set(data)
    } catch (error) {
      this.status.set(errorStatus(error))
    }
  }

  caseId(): number | null {
    const id = this.id()
    return id ? Number(id) : null
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && (this.form.dirty || this.notifyForm.dirty)
  }

  onUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault()
    }
  }

  onSummaryTyped(text: string): void {
    this.setValue(this.form.controls.summary, text)
  }

  onSummaryPicked(option: Option): void {
    const summary = option.name.replace(/^TC-\d+: /, '')
    this.summaryBox()?.text.set(summary)
    this.setValue(this.form.controls.summary, summary)
  }

  onText(text: string): void {
    this.setValue(this.form.controls.text, text)
  }

  onSetupDuration(value: number | null): void {
    this.setValue(this.form.controls.setup_duration, value)
  }

  onTestingDuration(value: number | null): void {
    this.setValue(this.form.controls.testing_duration, value)
  }

  onTemplate(id: number | null): void {
    const text = this.templates().find(template => template.id === id)?.text ?? ''
    this.editor()?.setValue(text)
    this.onText(text)
  }

  async onProductChange(): Promise<void> {
    const { product, category } = this.form.controls
    category.setValue(null)
    this.categories.set([])
    if (product.value === null) {
      return
    }

    const selected = product.value
    try {
      const categories = await this.api.categories(selected)
      if (selected === product.value) {
        this.categories.set(categories)
        category.setValue(categories[0]?.id ?? null)
      }
    } catch (error) {
      this.notify.failure(error)
    }
  }

  addProduct(): void {
    this.popup.addRelated('id_product', addProductUrl(), (id, name) => {
      this.products.update(products => [...products, { id, name }])
      this.setValue(this.form.controls.product, id)
      void this.onProductChange()
    })
  }

  addCategory(): void {
    const product = this.form.value.product
    if (!product) {
      return
    }
    this.popup.addRelated('id_category', addCategoryUrl(product), (id, name) => {
      this.categories.update(categories => [...categories, { id, name }])
      this.setValue(this.form.controls.category, id)
    })
  }

  addTemplate(): void {
    this.popup.addRelated('id_template', addTemplateUrl(), () => void this.reloadTemplates())
  }

  async save(): Promise<void> {
    this.errors.set([])
    this.clearServerErrors()
    this.form.markAllAsTouched()
    this.notifyForm.markAllAsTouched()
    if (this.form.invalid || this.notifyForm.invalid || this.saving()) {
      return
    }

    this.saving.set(true)
    try {
      const { id } = await this.api.save(this.caseId(), this.form.getRawValue(), this.notifyForm.getRawValue(),
        this.data()?.fromPlan?.id ?? null)
      this.saved = true
      await this.router.navigateByUrl(`/case/${id}/`)
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 400 && error.error?.errors) {
        this.errors.set(assignErrors(error.error.errors, [this.form, this.notifyForm]))
      } else {
        this.notify.failure(error)
      }
    } finally {
      this.saving.set(false)
    }
  }

  /** the server decides again, the validators of the client are run again */
  private clearServerErrors(): void {
    for (const group of [this.form, this.notifyForm]) {
      for (const control of Object.values(group.controls)) {
        if (control.errors?.['server']) {
          control.updateValueAndValidity({ emitEvent: false })
        }
      }
    }
  }

  /** the popup only knows the name of the new template, not its text */
  private async reloadTemplates(): Promise<void> {
    try {
      this.templates.set((await this.api.form(null, this.fromPlan)).templates)
    } catch (error) {
      this.notify.failure(error)
    }
  }

  private setValue<T>(control: FormControl<T>, value: T): void {
    control.setValue(value)
    control.markAsDirty()
  }
}
