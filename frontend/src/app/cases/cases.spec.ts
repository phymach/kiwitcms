import { TestBed } from '@angular/core/testing'
import { convertToParamMap, provideRouter } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { CaseSearch } from './case-search'
import { formFromUrl, formToRpc, formToUrl, withChildPlans } from './case-search-query'
import { CasesApi } from './cases.api'
import { CaseSearchOptions, CaseSearchRecord } from './cases.models'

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
