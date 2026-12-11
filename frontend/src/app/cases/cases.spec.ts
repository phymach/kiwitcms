import { HttpErrorResponse } from '@angular/common/http'
import { TestBed } from '@angular/core/testing'
import { convertToParamMap, provideRouter, withComponentInputBinding } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { Dialogs } from '../shared/dialogs'
import { PlansApi } from '../plans/plans.api'
import { CaseComponents } from './case-components'
import { CaseDetail } from './case-detail'
import { CasePlans, canAddPlan } from './case-plans'
import { CaseSearch } from './case-search'
import { formFromUrl, formToRpc, formToUrl, withChildPlans } from './case-search-query'
import { CasesApi } from './cases.api'
import { CaseDetailData, CaseSearchOptions, CaseSearchRecord } from './cases.models'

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
    expect(element().querySelector('a[href="/cases/3/edit/"]')).toBeNull()
  })

  it('has an edit button when the menu has the edit URL', async () => {
    const { settle, element } = await setup('/case/3',
      id => Promise.resolve(detail(id, [{ label: 'Edit', url: `/cases/${id}/edit/` }])))
    await settle()
    expect(element().querySelector('a[href="/cases/3/edit/"]')).not.toBeNull()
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

  it('shows no add or remove without permission', async () => {
    const { fixture, settle } = setup(false, false)
    await settle()
    const element = fixture.nativeElement as HTMLElement
    expect(element.querySelector('app-autocomplete')).toBeNull()
    expect(element.querySelector('button')).toBeNull()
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
