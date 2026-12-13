import { HttpErrorResponse } from '@angular/common/http'
import { Component, input, output } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { Autocomplete } from '../shared/autocomplete'
import { FormBuilder } from '@angular/forms'
import { Router, UrlSerializer, convertToParamMap, provideRouter, withComponentInputBinding } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { Dialogs } from '../shared/dialogs'
import { PlansApi } from '../plans/plans.api'
import { CaseComponents } from './case-components'
import { CaseClone, checkedIds } from './case-clone'
import { CaseDetail } from './case-detail'
import { CaseExecutions } from './case-executions'
import { CaseForm, assignErrors, cancelUrl } from './case-form'
import { CasePlans, canAddPlan } from './case-plans'
import { CaseSearch } from './case-search'
import { formFromUrl, formToRpc, formToUrl, withChildPlans } from './case-search-query'
import { SlashlessUrlSerializer } from '../core/slash-location.strategy'
import { CasesApi } from './cases.api'
import { CaseCloneData, CaseDetailData, CaseFormData, CaseSearchOptions, CaseSearchRecord } from './cases.models'
import { MarkdownEditor } from '../shared/markdown-editor'
import { PopupService } from '../core/popup.service'

describe('case search query', () => {
  const plans = [{ id: 1, name: 'a', parent: null }, { id: 2, name: 'b', parent: 1 },
    { id: 3, name: 'c', parent: 2 }, { id: 4, name: 'd', parent: null }]
  const empty = formFromUrl(convertToParamMap({}))

  it('defaults', () => {
    expect(empty.include_product).toBe(true)
    expect(empty.include_child_tps).toBe(false)
    expect(empty.plan).toEqual([])
    expect(formToRpc(empty, plans)).toEqual({})
  })
  it('reads repeated parameters', () => {
    const form = formFromUrl(convertToParamMap({ priority: ['1', '2'], plan: '4', is_automated: 'true' }))
    expect(form.priority).toEqual(['1', '2'])
    expect(form.plan).toEqual(['4'])
  })
  it('ignores an invalid is_automated', () => {
    expect(formFromUrl(convertToParamMap({ is_automated: 'x' })).is_automated).toBe('')
  })
  it('round trip through the URL', () => {
    const form = { ...empty, summary: 'x', plan: ['1'], include_child_tps: true, include_product: false, product: '5' }
    const url = formToUrl(form)
    expect(url['include_product']).toBe('0')
    expect(url['summary']).toBe('x')
    expect(url['author']).toBeNull()
    expect(formFromUrl(convertToParamMap(JSON.parse(JSON.stringify(url, (_, v) => v ?? undefined))))).toEqual(form)
  })
  it('descendants of the selected plans', () => {
    expect(withChildPlans([1], plans)).toEqual([1, 2, 3])
    expect(withChildPlans([2, 4], plans)).toEqual([2, 4, 3])
    expect(withChildPlans([9], plans)).toEqual([9])
  })
  it('query', () => {
    expect(formToRpc({ ...empty, product: '5', before: '2026-01-02', run: '7', is_automated: 'false',
      tag: 'a, b', priority: ['1'], plan: ['1'], include_child_tps: true }, plans)).toEqual({
      category__product: '5', create_date__lte: '2026-01-02 23:59:59', executions__run__in: ['7'],
      is_automated: false, tag__name__in: ['a', 'b'], priority__in: ['1'], plan__in: [1, 2, 3]
    })
  })
  it('product only fills the lists', () => {
    expect(formToRpc({ ...empty, product: '5', include_product: false }, plans)).toEqual({})
  })
})

describe('CaseSearch', () => {
  const emptyOptions: CaseSearchOptions = {
    products: [], priorities: [], statuses: [], categories: [], components: [], plans: []
  }
  const record = (id: number): CaseSearchRecord => ({
    id, summary: `case ${id}`, create_date: '2026-01-01 00:00:00', history_date: '2026-01-01 00:00:00', is_automated: false,
    category__name: '', priority__value: '', case_status__name: '', author__username: '', default_tester__username: null
  })

  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(r => resolve = r)
    return { promise, resolve }
  }

  async function setup(url: string, filter: (query: Record<string, unknown>) => Promise<unknown>,
    searchOptions: () => Promise<CaseSearchOptions> = () => Promise.resolve(emptyOptions)) {
    const call = vi.fn((method: string, query: Record<string, unknown>) =>
      method === 'TestCase.filter' ? filter(query) : Promise.resolve([]))
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'cases/search', component: CaseSearch }]),
        { provide: RpcService, useValue: { call } },
        { provide: CasesApi, useValue: { searchOptions } },
        { provide: BootstrapService, useValue: { data: { defaultPageSize: 20 }, can: () => true } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    const harness = await RouterTestingHarness.create(url)
    const component = harness.routeDebugElement!.componentInstance as CaseSearch
    const filters = () => call.mock.calls.filter(([method]) => method === 'TestCase.filter')
    const settle = async () => { await harness.fixture.whenStable(); await new Promise(r => setTimeout(r)) }
    return { call, component, filters, settle }
  }

  it('does not search again when the URL changes because of a submit', async () => {
    const { component, filters, settle } = await setup('/cases/search?summary=a', () => Promise.resolve([]))
    await settle()
    expect(filters().length).toBe(1)
    component.form.patchValue({ summary: 'b', plan: ['1'] })
    component.submit()
    await settle()
    expect(filters().length).toBe(2)
  })

  it('only the last of two overlapping searches sets the rows', async () => {
    const pending = [deferred<CaseSearchRecord[]>(), deferred<CaseSearchRecord[]>()]
    let n = 0
    const { component, settle } = await setup('/cases/search', () => n < 2 ? pending[n++].promise : Promise.resolve([]))
    component.form.patchValue({ summary: 'x' })
    component.submit()
    await settle()
    pending[1].resolve([record(2)])
    await settle()
    pending[0].resolve([record(1)])
    await settle()
    expect(component.rows().map(row => row.id)).toEqual([2])
    expect(component.loading()).toBe(false)
  })

  it('child plans come from options which load later', async () => {
    const options = deferred<CaseSearchOptions>()
    const { filters, settle } = await setup('/cases/search?plan=1&include_child_tps=1&product=5',
      () => Promise.resolve([]), () => options.promise)
    await settle()
    expect(filters().length).toBe(0)
    options.resolve({ ...emptyOptions, plans: [{ id: 1, name: 'a', parent: null }, { id: 2, name: 'b', parent: 1 }] })
    await settle()
    expect(filters().map(([, query]) => query['plan__in'])).toEqual([[1, 2]])
  })

  it('does not ask for tags and components without results', async () => {
    const { call, settle } = await setup('/cases/search', () => Promise.resolve([]))
    await settle()
    expect(call.mock.calls.map(([method]) => method)).toEqual(['TestCase.filter'])
  })
})

describe('canAddPlan', () => {
  it('a plan can be added only once', () => {
    expect(canAddPlan(2, [{ id: 1 }])).toBe(true)
    expect(canAddPlan(1, [{ id: 1 }])).toBe(false)
  })
})

describe('CaseDetail', () => {
  const detail = (id: number, menu: CaseDetailData['menu'] = []): CaseDetailData => ({
    id, summary: `case ${id}`, html: '<p>text</p>', notes: '', author: { id: 1, username: 'a' }, defaultTester: null,
    product: { id: 1, name: 'p' }, category: 'c', status: { name: 'CONFIRMED', isConfirmed: true }, priority: 'P1',
    createDate: '2026-01-01T00:00:00', setupDuration: null, testingDuration: null, expectedDuration: 0,
    isAutomated: false, script: '', arguments: '', requirement: '', extraLink: null, executions: [], attachments: [], menu
  })

  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(r => resolve = r)
    return { promise, resolve }
  }

  async function setup(url: string, load: (id: number) => Promise<CaseDetailData>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'case/:id', component: CaseDetail }], withComponentInputBinding()),
        { provide: CasesApi, useValue: { case: load } },
        { provide: RpcService, useValue: { call: () => Promise.resolve([]) } },
        { provide: BootstrapService, useValue: { data: { defaultPageSize: 20 }, can: () => true } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    const harness = await RouterTestingHarness.create(url)
    const settle = async () => { await harness.fixture.whenStable(); await new Promise(r => setTimeout(r)); harness.detectChanges() }
    const element = () => harness.routeNativeElement as HTMLElement
    return { harness, settle, element }
  }

  it('shows the error page on 404 and no case', async () => {
    const { settle, element } = await setup('/case/9', () => Promise.reject(new HttpErrorResponse({ status: 404 })))
    await settle()
    expect(element().textContent).toContain('Page not found')
    expect(element().querySelector('h1')?.textContent).not.toContain('TC-')
  })

  it('has no edit button when the menu has no edit URL', async () => {
    const { settle, element } = await setup('/case/3', id => Promise.resolve(detail(id)))
    await settle()
    expect(element().querySelector('h1')?.textContent).toContain('TC-3: case 3')
    expect(element().querySelector('a[href="/case/3/edit/"]')).toBeNull()
  })

  it('has an edit button when the menu has the edit URL', async () => {
    const { settle, element } = await setup('/case/3',
      id => Promise.resolve(detail(id, [{ label: 'Edit', url: `/case/${id}/edit/` }])))
    await settle()
    expect(element().querySelector('a[href="/case/3/edit/"]')).not.toBeNull()
  })

  it('ignores the response for a previous id and drops its data', async () => {
    const pending = new Map([[1, deferred<CaseDetailData>()], [2, deferred<CaseDetailData>()]])
    const { harness, settle, element } = await setup('/case/1', id => pending.get(id)!.promise)
    await harness.navigateByUrl('/case/2')
    await settle()
    pending.get(2)!.resolve(detail(2))
    await settle()
    pending.get(1)!.resolve(detail(1))
    await settle()
    expect(element().querySelector('h1')?.textContent).toContain('TC-2: case 2')
  })

  it('does not keep the previous case while the next one loads', async () => {
    const next = deferred<CaseDetailData>()
    const { harness, settle, element } = await setup('/case/1', id => id === 1 ? Promise.resolve(detail(1)) : next.promise)
    await settle()
    expect(element().querySelector('h1')?.textContent).toContain('TC-1')
    await harness.navigateByUrl('/case/2')
    await settle()
    expect(element().querySelector('h1')).toBeNull()
  })
})

describe('CasePlans', () => {
  const plan = (id: number) => ({ id, name: `plan ${id}`, author__username: 'a', type__name: 't', product__name: 'p' })

  function setup(canAdd = true, canRemove = true, confirmed = true) {
    const call = vi.fn((method: string) => Promise.resolve(method === 'TestPlan.filter' ? [plan(1)] : null))
    const confirm = vi.fn(() => Promise.resolve(confirmed))
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: RpcService, useValue: { call } },
        { provide: PlansApi, useValue: { findPlans: () => Promise.resolve([]) } },
        { provide: Dialogs, useValue: { confirm } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    const fixture = TestBed.createComponent(CasePlans)
    fixture.componentRef.setInput('caseId', 7)
    fixture.componentRef.setInput('canAdd', canAdd)
    fixture.componentRef.setInput('canRemove', canRemove)
    const settle = async () => { await fixture.whenStable(); await new Promise(r => setTimeout(r)); fixture.detectChanges() }
    const calls = (method: string) => call.mock.calls.filter(([m]) => m === method)
    return { fixture, call, calls, confirm, settle }
  }

  it('asks before removing the case from a plan', async () => {
    const { fixture, calls, confirm, settle } = setup(true, true, false)
    await settle()
    await fixture.componentInstance.remove(fixture.componentInstance.rows()[0])
    expect(confirm).toHaveBeenCalled()
    expect(calls('TestPlan.remove_case')).toEqual([])
  })

  it('removes after the confirmation', async () => {
    const { fixture, call, confirm, settle } = setup()
    await settle()
    await fixture.componentInstance.remove(fixture.componentInstance.rows()[0])
    expect(confirm).toHaveBeenCalled()
    expect(call).toHaveBeenCalledWith('TestPlan.remove_case', [1, 7])
  })

  it('does not add a plan twice', async () => {
    const { fixture, calls, settle } = setup()
    await settle()
    fixture.componentInstance.selected.set({ id: 1, name: 'TP-1: plan 1' })
    await fixture.componentInstance.add()
    expect(calls('TestPlan.add_case')).toEqual([])
    fixture.componentInstance.selected.set({ id: 2, name: 'TP-2: plan 2' })
    await fixture.componentInstance.add()
    expect(calls('TestPlan.add_case')).toEqual([['TestPlan.add_case', [2, 7]]])
  })

  it('disables the add button for a plan which is listed already', async () => {
    const { fixture, settle } = setup()
    await settle()
    const button = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.add button')!
    expect(button().disabled).toBe(true)
    fixture.componentInstance.selected.set({ id: 1, name: 'TP-1: plan 1' })
    await settle()
    expect(button().disabled).toBe(true)
    fixture.componentInstance.selected.set({ id: 2, name: 'TP-2: plan 2' })
    await settle()
    expect(button().disabled).toBe(false)
  })

  it('adds the chosen plan when Enter is pressed', async () => {
    const { fixture, calls, settle } = setup()
    await settle()
    fixture.componentInstance.selected.set({ id: 2, name: 'TP-2: plan 2' })
    const box = fixture.debugElement.query(By.directive(Autocomplete)).componentInstance as Autocomplete
    box.entered.emit('TP-2: plan 2')
    await settle()
    expect(calls('TestPlan.add_case')).toEqual([['TestPlan.add_case', [2, 7]]])
  })

  it('shows no add or remove without permission', async () => {
    const { fixture, settle } = setup(false, false)
    await settle()
    const element = fixture.nativeElement as HTMLElement
    expect(element.querySelector('app-autocomplete')).toBeNull()
    expect(element.querySelector('button')).toBeNull()
  })
})

describe('CaseExecutions', () => {
  const groups: CaseDetailData['executions'] = [{
    plan: { id: 4, name: 'plan four' },
    executions: [{
      id: 9, runId: 6, runSummary: 'run six', status: { name: 'PASSED', icon: 'fa fa-check', color: 'green' },
      testedBy: 'tester', stopDate: null, bugs: [], comments: []
    }]
  }]

  it('is collapsed by default and expands', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: I18nService, useValue: { t: (text: string) => text } }]
    })
    const fixture = TestBed.createComponent(CaseExecutions)
    fixture.componentRef.setInput('groups', groups)
    fixture.detectChanges()
    const element = fixture.nativeElement as HTMLElement
    const button = () => element.querySelector<HTMLButtonElement>('.exec-head button')!
    expect(element.textContent).toContain('TP-4: plan four')
    expect(element.textContent).not.toContain('TE-9')
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(button().getAttribute('aria-label')).toBe('Show more TP-4')

    button().click()
    fixture.detectChanges()
    expect(element.textContent).toContain('TE-9')
    expect(button().getAttribute('aria-expanded')).toBe('true')
    expect(button().getAttribute('aria-label')).toBe('Show less TP-4')
  })
})

describe('CaseComponents', () => {
  function setup(canAdd: boolean, canRemove: boolean) {
    const call = vi.fn((method: string) => Promise.resolve(method === 'Component.filter' ? [{ id: 4, name: 'comp' }] : null))
    TestBed.configureTestingModule({
      providers: [
        { provide: RpcService, useValue: { call } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    const fixture = TestBed.createComponent(CaseComponents)
    fixture.componentRef.setInput('caseId', 7)
    fixture.componentRef.setInput('productId', 2)
    fixture.componentRef.setInput('canAdd', canAdd)
    fixture.componentRef.setInput('canRemove', canRemove)
    const settle = async () => { await fixture.whenStable(); await new Promise(r => setTimeout(r)); fixture.detectChanges() }
    return { fixture, call, settle }
  }

  it('shows no add or remove without permission', async () => {
    const { fixture, settle } = setup(false, false)
    await settle()
    const element = fixture.nativeElement as HTMLElement
    expect(element.textContent).toContain('comp')
    expect(element.querySelector('app-autocomplete')).toBeNull()
    expect(element.querySelector('button')).toBeNull()
  })

  it('shows add and remove with permission', async () => {
    const { fixture, settle } = setup(true, true)
    await settle()
    const element = fixture.nativeElement as HTMLElement
    expect(element.querySelector('app-autocomplete')).not.toBeNull()
    expect(element.querySelector('button')).not.toBeNull()
  })

  it('adds and removes through the RPC methods', async () => {
    const { fixture, call, settle } = setup(true, true)
    await settle()
    await fixture.componentInstance.add('new')
    await fixture.componentInstance.remove({ id: 4 })
    expect(call).toHaveBeenCalledWith('TestCase.add_component', [7, 'new'])
    expect(call).toHaveBeenCalledWith('TestCase.remove_component', [7, 4])
  })
})

describe('case form', () => {
  it('assigns server errors to the form which has the field', () => {
    const fb = new FormBuilder().nonNullable
    const form = fb.group({ summary: [''] })
    const notify = fb.group({ cc_list: [''] })
    const others = assignErrors({ summary: ['a', 'b'], cc_list: ['c'], __all__: ['d'] }, [form, notify])
    expect(form.controls.summary.errors).toEqual({ server: 'a b' })
    expect(form.controls.summary.touched).toBe(true)
    expect(notify.controls.cc_list.errors).toEqual({ server: 'c' })
    expect(others).toEqual(['d'])
  })
  it('cancel', () => {
    expect(cancelUrl('5', null)).toBe('/case/5/')
    expect(cancelUrl(undefined, { id: 7, name: 'x' })).toBe('/plan/7/')
    expect(cancelUrl(undefined, null)).toBe('/')
  })
})

@Component({ selector: 'app-markdown-editor', template: '' })
class EditorStub {
  readonly label = input('')
  readonly value = input('')
  readonly autosaveId = input('')
  readonly valueChange = output<string>()
  shown = ''
  setValue(text: string): void { this.shown = text; this.valueChange.emit(text) }
}

@Component({ selector: 'app-detail-stub', template: '' })
class DetailStub {}

describe('CaseForm', () => {
  const formData = (over: Partial<CaseFormData> = {}): CaseFormData => ({
    values: {
      summary: '', default_tester: '', product: 1, category: 10, case_status: 1, priority: 1, is_automated: false,
      setup_duration: null, testing_duration: null, text: '', script: '', arguments: '', requirement: '',
      extra_link: '', notes: ''
    },
    notify: {
      notify_on_case_update: true, notify_on_case_delete: true, auto_to_case_author: true, auto_to_case_tester: true,
      auto_to_run_manager: true, auto_to_run_tester: true, auto_to_execution_assignee: true, cc_list: ''
    },
    products: [{ id: 1, name: 'p1' }, { id: 2, name: 'p2' }],
    categories: [{ id: 10, name: 'c10' }],
    statuses: [{ id: 1, name: 'CONFIRMED' }],
    priorities: [{ id: 1, name: 'P1' }],
    templates: [{ id: 3, name: 'tpl', text: 'steps' }],
    fromPlan: null,
    ...over
  })

  function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(r => resolve = r)
    return { promise, resolve }
  }

  async function setup(url: string, data: CaseFormData = formData(), can = true) {
    const api = {
      form: vi.fn(() => Promise.resolve(data)),
      save: vi.fn(() => Promise.resolve({ id: 7 })),
      categories: vi.fn((product: number) => Promise.resolve([{ id: product * 100, name: `c${product}` }]))
    }
    const popup = { addRelated: vi.fn(), clear: vi.fn() }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'cases/new', component: CaseForm },
          { path: 'case/:id/edit', component: CaseForm },
          { path: 'case/:id', component: DetailStub }
        ], withComponentInputBinding()),
        { provide: UrlSerializer, useClass: SlashlessUrlSerializer },
        { provide: CasesApi, useValue: api },
        { provide: PlansApi, useValue: { findCases: () => Promise.resolve([]) } },
        { provide: PopupService, useValue: popup },
        { provide: BootstrapService, useValue: { data: { defaultPageSize: 20 }, can: () => can } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    TestBed.overrideComponent(CaseForm, { remove: { imports: [MarkdownEditor] }, add: { imports: [EditorStub] } })
    const harness = await RouterTestingHarness.create(url)
    const settle = async () => { await harness.fixture.whenStable(); await new Promise(r => setTimeout(r)); harness.detectChanges() }
    await settle()
    const component = harness.routeDebugElement!.componentInstance as CaseForm
    const element = () => harness.routeNativeElement as HTMLElement
    return { harness, api, popup, settle, component, element }
  }

  it('loads without changing anything and passes from_plan', async () => {
    const { api, component } = await setup('/cases/new?from_plan=4',
      formData({ fromPlan: { id: 4, name: 'plan four' } }))
    expect(api.form).toHaveBeenCalledWith(null, '4')
    expect(component.hasUnsavedChanges()).toBe(false)
  })

  it('shows the plan the case is created for', async () => {
    const { element } = await setup('/cases/new?from_plan=4', formData({ fromPlan: { id: 4, name: 'plan four' } }))
    expect(element().querySelector('a[href="/plan/4/"]')?.textContent).toContain('TP-4: plan four')
  })

  it('saves the values, notify and fromPlan and goes to the case', async () => {
    const { api, settle, component } = await setup('/cases/new?from_plan=4',
      formData({ fromPlan: { id: 4, name: 'plan four' } }))
    component.form.controls.summary.setValue('<b>&"\'')
    component.notifyForm.controls.cc_list.setValue('a@b.c')
    await component.save()
    await settle()
    const [id, values, notify, fromPlan] = api.save.mock.calls[0] as unknown as unknown[]
    expect(id).toBeNull()
    expect((values as { summary: string }).summary).toBe('<b>&"\'')
    expect((notify as { cc_list: string }).cc_list).toBe('a@b.c')
    expect(fromPlan).toBe(4)
    expect(TestBed.inject(Router).url).toBe('/case/7')
    expect(component.hasUnsavedChanges()).toBe(false)
  })

  it('edits an existing case without a template', async () => {
    const { api, component, element } = await setup('/case/5/edit')
    expect(api.form).toHaveBeenCalledWith(5, null)
    expect(element().querySelector('app-autocomplete')).toBeNull()
    await component.save()
    // empty summary
    expect(api.save).not.toHaveBeenCalled()
    component.form.controls.summary.setValue('x')
    await component.save()
    expect(api.save).toHaveBeenCalledWith(5, expect.anything(), expect.anything(), null)
  })

  it('does not save when required fields are empty', async () => {
    const { api, component } = await setup('/cases/new')
    await component.save()
    expect(api.save).not.toHaveBeenCalled()
    expect(component.form.controls.summary.touched).toBe(true)
  })

  it('shows the errors of the server next to the fields of both forms', async () => {
    const { api, component, settle, element } = await setup('/cases/new')
    api.save.mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { errors: {
      summary: ['bad summary'], setup_duration: ['bad setup'], testing_duration: ['bad testing'], text: ['bad text'],
      default_tester: ['bad tester'], cc_list: ['bad cc'], __all__: ['general problem']
    } } }))
    component.form.controls.summary.setValue('x')
    await component.save()
    await settle()
    const text = element().textContent
    for (const message of ['bad summary', 'bad setup', 'bad testing', 'bad text', 'bad tester', 'bad cc', 'general problem']) {
      expect(text).toContain(message)
    }
  })

  const editorStub = (harness: RouterTestingHarness) =>
    harness.routeDebugElement!.query(By.directive(EditorStub)).componentInstance as EditorStub

  it('marks the form dirty when the summary is typed', async () => {
    const { component, element, settle } = await setup('/cases/new')
    const input = element().querySelector('app-autocomplete input') as HTMLInputElement
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))
    await settle()
    expect(component.form.controls.summary.value).toBe('typed')
    expect(component.hasUnsavedChanges()).toBe(true)
  })

  it('marks the form dirty when the text is typed', async () => {
    const { harness, component } = await setup('/cases/new')
    expect(component.hasUnsavedChanges()).toBe(false)
    editorStub(harness).valueChange.emit('typed text')
    expect(component.form.controls.text.value).toBe('typed text')
    expect(component.hasUnsavedChanges()).toBe(true)
  })

  it.each([['setup', 0, 'setup_duration'], ['testing', 1, 'testing_duration']] as const)(
    'marks the form dirty when the %s duration is typed', async (_, index, field) => {
      const { component, element, settle } = await setup('/cases/new')
      expect(component.hasUnsavedChanges()).toBe(false)
      const boxes = element().querySelectorAll('app-duration-input')[index].querySelectorAll('input')
      const minutes = boxes[2] as HTMLInputElement
      minutes.value = '2'
      minutes.dispatchEvent(new Event('input'))
      await settle()
      expect(component.form.controls[field].value).toBe(120)
      expect(component.hasUnsavedChanges()).toBe(true)
    })

  it('opens the picked similar case in a new window and keeps the typed summary', async () => {
    const { component } = await setup('/cases/new')
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    component.onSummaryTyped('login')
    component.onSummaryPicked({ id: 3, name: 'TC-3: login works' })
    expect(open).toHaveBeenCalledWith('/case/3/', '_blank', 'noopener')
    expect(component.form.controls.summary.value).toBe('login')
    expect(component.hasUnsavedChanges()).toBe(true)
    open.mockRestore()
  })

  it('does not change a pristine form when a similar case is picked', async () => {
    const { component } = await setup('/cases/new')
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    component.onSummaryPicked({ id: 3, name: 'TC-3: login works' })
    expect(component.form.controls.summary.value).toBe('')
    expect(component.hasUnsavedChanges()).toBe(false)
    open.mockRestore()
  })

  it('loads the new plan when only from_plan changes and nothing was typed', async () => {
    const { api, harness, settle, component } = await setup('/cases/new?from_plan=4',
      formData({ fromPlan: { id: 4, name: 'plan four' } }))
    api.form.mockImplementation(() => Promise.resolve(formData()))
    await harness.navigateByUrl('/cases/new')
    await settle()
    expect(api.form).toHaveBeenLastCalledWith(null, null)
    expect(component.data()?.fromPlan).toBeNull()
    component.form.controls.summary.setValue('x')
    await component.save()
    expect((api.save.mock.calls[0] as unknown as unknown[])[3]).toBeNull()
  })

  it('keeps what was typed and only updates the plan when from_plan changes', async () => {
    const { api, harness, settle, component } = await setup('/cases/new?from_plan=4',
      formData({ fromPlan: { id: 4, name: 'plan four' } }))
    component.onSummaryTyped('typed text')
    api.form.mockImplementation(() => Promise.resolve(formData({ fromPlan: { id: 5, name: 'plan five' } })))
    await harness.navigateByUrl('/cases/new?from_plan=5')
    await settle()
    expect(api.form).toHaveBeenLastCalledWith(null, '5')
    expect(component.form.controls.summary.value).toBe('typed text')
    expect(component.hasUnsavedChanges()).toBe(true)
    expect(component.data()?.fromPlan).toEqual({ id: 5, name: 'plan five' })
    await component.save()
    expect((api.save.mock.calls[0] as unknown as unknown[])[3]).toBe(5)
  })

  it('reloads the categories when the product changes and ignores an outdated response', async () => {
    const { api, component } = await setup('/cases/new')
    const slow = deferred<{ id: number, name: string }[]>()
    api.categories.mockImplementationOnce(() => slow.promise)
    component.form.controls.product.setValue(2)
    const first = component.onProductChange()
    expect(component.form.controls.category.value).toBeNull()
    component.form.controls.product.setValue(1)
    await component.onProductChange()
    expect(component.categories()).toEqual([{ id: 100, name: 'c1' }])
    expect(component.form.controls.category.value).toBe(100)
    slow.resolve([{ id: 200, name: 'c2' }])
    await first
    expect(component.categories()).toEqual([{ id: 100, name: 'c1' }])
    expect(component.form.controls.category.value).toBe(100)
  })

  it('replaces the text with the template and marks the form dirty', async () => {
    const { harness, component } = await setup('/cases/new')
    expect(component.hasUnsavedChanges()).toBe(false)
    component.onTemplate(3)
    expect(editorStub(harness).shown).toBe('steps')
    expect(component.form.controls.text.value).toBe('steps')
    expect(component.hasUnsavedChanges()).toBe(true)
  })

  it('lets the server decide again after a failed save', async () => {
    const { api, component } = await setup('/cases/new')
    api.save.mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { errors: {
      default_tester: ['unknown user'], product: ['bad product']
    } } }))
    component.form.controls.summary.setValue('x')
    await component.save()
    expect(component.form.controls.default_tester.errors).toEqual({ server: 'unknown user' })
    expect(component.form.controls.product.errors).toEqual({ server: 'bad product' })
    await component.save()
    expect(api.save).toHaveBeenCalledTimes(2)
    expect(component.form.controls.default_tester.errors).toBeNull()
    // the validators of the client stay
    component.form.controls.category.setValue(null)
    await component.save()
    expect(api.save).toHaveBeenCalledTimes(2)
    expect(component.form.controls.category.errors).toEqual({ required: true })
  })

  it('refreshes only the templates after adding one', async () => {
    const { api, popup, component } = await setup('/cases/new')
    component.form.controls.summary.setValue('keep')
    api.form.mockResolvedValueOnce(formData({ templates: [{ id: 3, name: 'tpl', text: 'steps' }, { id: 4, name: 'new', text: 'n' }] }))
    component.addTemplate()
    const [, , callback] = popup.addRelated.mock.calls[0] as unknown as [string, string, (id: number, name: string) => void]
    callback(4, 'new')
    await new Promise(r => setTimeout(r))
    expect(component.templates().map(t => t.id)).toEqual([3, 4])
    expect(component.form.controls.summary.value).toBe('keep')
    expect(component.form.controls.text.value).toBe('')
  })

  it('has no add buttons without permission', async () => {
    const { element } = await setup('/cases/new', formData(), false)
    expect(element().querySelector('button[aria-label="add new Product"]')).toBeNull()
  })
})

describe('checkedIds', () => {
  it('checked IDs keep their order', () => {
    expect(checkedIds([{ id: 3 }, { id: 1 }, { id: 2 }], new Set([1]))).toEqual([3, 2])
    expect(checkedIds([], new Set())).toEqual([])
  })
})

describe('CaseClone', () => {
  const cloneData = (over: Partial<CaseCloneData> = {}): CaseCloneData => ({
    cases: [{ id: 3, summary: 'three' }, { id: 5, summary: '<b>five</b>' }],
    plans: [{ id: 8, name: 'plan eight' }, { id: 9, name: 'plan nine' }],
    ...over
  })

  async function setup(data: CaseCloneData = cloneData(), url = '/cases/clone?c=3&c=5') {
    const api = {
      cloneData: vi.fn(() => Promise.resolve(data)),
      clone: vi.fn(() => Promise.resolve({ url: '/plan/8/', message: '' }))
    }
    const notify = { info: vi.fn(), error: vi.fn(), failure: vi.fn(), describe: vi.fn(() => 'failed') }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'cases/clone', component: CaseClone },
          { path: 'plan/:id', component: DetailStub },
          { path: 'case/:id/edit', component: DetailStub }
        ]),
        { provide: UrlSerializer, useClass: SlashlessUrlSerializer },
        { provide: CasesApi, useValue: api },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: notify }
      ]
    })
    const harness = await RouterTestingHarness.create(url)
    const settle = async () => { await harness.fixture.whenStable(); await new Promise(r => setTimeout(r)); harness.detectChanges() }
    await settle()
    const component = harness.routeDebugElement!.componentInstance as CaseClone
    const element = () => harness.routeNativeElement as HTMLElement
    return { harness, api, notify, settle, component, element }
  }

  it('sends everything by default and goes to the returned url', async () => {
    const { api, component, settle } = await setup()
    expect(api.cloneData).toHaveBeenCalledWith(['3', '5'])
    await component.clone()
    await settle()
    expect(api.clone).toHaveBeenCalledWith([3, 5], [8, 9])
    expect(TestBed.inject(Router).url).toBe('/plan/8')
  })

  it('shows a progress bar while the data is loading', async () => {
    let resolve!: (data: CaseCloneData) => void
    const pending = new Promise<CaseCloneData>(done => { resolve = done })
    const api = { cloneData: vi.fn(() => pending), clone: vi.fn() }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'cases/clone', component: CaseClone }]),
        { provide: UrlSerializer, useClass: SlashlessUrlSerializer },
        { provide: CasesApi, useValue: api },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: {} }
      ]
    })
    const harness = await RouterTestingHarness.create('/cases/clone?c=3')
    harness.detectChanges()
    const element = harness.routeNativeElement as HTMLElement
    expect(element.querySelector('mat-progress-bar')).not.toBeNull()
    resolve(cloneData())
    await harness.fixture.whenStable()
    await new Promise(r => setTimeout(r))
    harness.detectChanges()
    expect(element.querySelector('mat-progress-bar')).toBeNull()
    expect(element.textContent).toContain('TC-3')
  })

  it('shows one toggle per plan and case', async () => {
    const { element } = await setup()
    expect(element().querySelectorAll('mat-slide-toggle').length).toBe(4)
    expect(element().textContent).toContain('TP-8: plan eight')
    expect(element().textContent).toContain('TC-5: <b>five</b>')
    expect(element().querySelector('b')).toBeNull()
  })

  it('leaves out the unchecked ones', async () => {
    const { api, component, element, settle } = await setup()
    const toggles = element().querySelectorAll<HTMLButtonElement>('mat-slide-toggle button')
    toggles[0].click() // plan 8
    toggles[2].click() // case 3
    await settle()
    await component.clone()
    expect(api.clone).toHaveBeenCalledWith([5], [9])
  })

  it('does not request when nothing is checked', async () => {
    const { api, notify, component } = await setup()
    component.toggleCase(3, false)
    component.toggleCase(5, false)
    await component.clone()
    expect(api.clone).not.toHaveBeenCalled()
    expect(notify.error).toHaveBeenCalledWith('At least one TestCase is required')
  })

  it('shows the message before going on', async () => {
    const { api, notify, component, settle } = await setup()
    api.clone.mockResolvedValueOnce({ url: '/case/7/edit', message: 'cloned' })
    await component.clone()
    await settle()
    expect(notify.info).toHaveBeenCalledWith('cloned')
    expect(TestBed.inject(Router).url).toBe('/case/7/edit')
  })

  it('shows the errors of a 400 and enables the button again', async () => {
    const { api, notify, component, element, settle } = await setup()
    api.clone.mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { errors: { plan: ['bad plan'], case: ['bad case'] } } }))
    await component.clone()
    await settle()
    expect(notify.error).toHaveBeenCalledWith('bad plan bad case')
    expect(component.busy()).toBe(false)
    expect(element().querySelector<HTMLButtonElement>('#clone-button')!.disabled).toBe(false)
  })

  it('shows other failures', async () => {
    const { api, notify, component } = await setup()
    const error = new HttpErrorResponse({ status: 500 })
    api.clone.mockRejectedValueOnce(error)
    await component.clone()
    expect(notify.failure).toHaveBeenCalledWith(error)
    expect(component.busy()).toBe(false)
  })

  it('shows the message and no form without cases', async () => {
    const { element } = await setup(cloneData({ cases: [] }), '/cases/clone')
    expect(element().textContent).toContain('At least one TestCase is required')
    expect(element().querySelector('mat-slide-toggle')).toBeNull()
    expect(element().querySelector('#clone-button')).toBeNull()
  })

  it('hides the plans section without plans', async () => {
    const { element } = await setup(cloneData({ plans: [] }))
    expect(element().querySelectorAll('mat-slide-toggle').length).toBe(2)
    expect(element().textContent).not.toContain('Add new TC into TP')
  })

  it('shows the error page when loading fails', async () => {
    const { harness, api, settle, component, element } = await setup()
    api.cloneData.mockRejectedValueOnce(new HttpErrorResponse({ status: 404 }))
    await harness.navigateByUrl('/cases/clone?c=1')
    await settle()
    expect(component.status()).toBe(404)
    expect(element().querySelector('app-error-page')).not.toBeNull()
    expect(element().querySelector('mat-slide-toggle')).toBeNull()
  })

  it('reads the query parameters again when the URL changes', async () => {
    const { harness, api, settle, component } = await setup()
    api.cloneData.mockResolvedValueOnce(cloneData({ cases: [{ id: 7, summary: 'seven' }], plans: [] }))
    await harness.navigateByUrl('/cases/clone?c=7')
    await settle()
    expect(api.cloneData).toHaveBeenLastCalledWith(['7'])
    expect(component.data()?.cases.map(c => c.id)).toEqual([7])
  })
})
