import { provideHttpClient, withInterceptors } from '@angular/common/http'
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing'
import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { RedirectCommand, UrlSerializer, provideRouter } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { authInterceptor } from './auth.interceptor'
import { BootstrapService } from './bootstrap.service'
import { errorInterceptor } from './error.interceptor'
import { REDIRECT_TO_LOGIN, loginUrl } from './login'
import { permissionGuard } from './permission.guard'
import { PopupService } from './popup.service'
import { RpcError, RpcService, unescapeDeep, unescapeHtml } from './rpc.service'
import { SlashlessUrlSerializer, addTrailingSlash, dropTrailingSlash } from './slash-location.strategy'
import { UiApiService } from './ui-api.service'

const tick = () => new Promise(resolve => setTimeout(resolve))

describe('unescapeHtml', () => {
  it('reverts html.escape()', () => {
    expect(unescapeHtml('&lt;b&gt; &amp; &quot;x&quot; &#x27;y&#x27; &#39;')).toBe('<b> & "x" \'y\' \'')
  })

  it('unescapes only once', () => {
    expect(unescapeHtml('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;')
    expect(unescapeHtml('&amp;amp;')).toBe('&amp;')
  })

  it('handles nested values and leaves the rest alone', () => {
    expect(unescapeDeep({ a: ['&lt;', { b: '&gt;' }], n: 1, t: true, z: null }))
      .toEqual({ a: ['<', { b: '>' }], n: 1, t: true, z: null })
  })
})

describe('addTrailingSlash', () => {
  it.each([
    ['/plan/search', '/plan/search/'],
    ['/plan/search/', '/plan/search/'],
    ['/plan/search?name=a/b', '/plan/search/?name=a/b'],
    ['/plan/1#top', '/plan/1/#top'],
    ['/plan/1/edit', '/plan/1/edit/'],
    ['/plan/1/clone?tree=1', '/plan/1/clone/?tree=1'],
    ['/plan/1/some-slug', '/plan/1/some-slug'],
    ['/plan/1/editing', '/plan/1/editing']
  ])('%s', (url, expected) => {
    expect(addTrailingSlash(url)).toBe(expected)
  })
})

it('loginUrl() keeps the query string', () => {
  expect(loginUrl({ pathname: '/plan/search/', search: '?name=a&type=1' }))
    .toBe('/accounts/login/?next=%2Fplan%2Fsearch%2F%3Fname%3Da%26type%3D1')
})

describe('HTTP', () => {
  const redirect = vi.fn()
  let http: HttpTestingController

  beforeEach(() => {
    redirect.mockReset()
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor, authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: REDIRECT_TO_LOGIN, useValue: redirect }
      ]
    })
    http = TestBed.inject(HttpTestingController)
  })

  afterEach(() => http.verify())

  async function load(values: object): Promise<void> {
    const loaded = TestBed.inject(BootstrapService).load()
    http.expectOne('/ui-api/bootstrap/').flush({ permissions: [], messages: [], csrfToken: 'one', ...values })
    await loaded
  }

  it('redirects to the login page after 401', async () => {
    void TestBed.inject(UiApiService).get('plans/1/')
    http.expectOne('/ui-api/plans/1/').flush({ error: 'x' }, { status: 401, statusText: 'x' })
    await tick()
    expect(redirect).toHaveBeenCalledOnce()
  })

  it('does not redirect after 403', async () => {
    const result = TestBed.inject(UiApiService).get('plans/1/')
    http.expectOne('/ui-api/plans/1/').flush({ error: 'x' }, { status: 403, statusText: 'x' })
    await expect(result).rejects.toMatchObject({ status: 403 })
    expect(redirect).not.toHaveBeenCalled()
  })

  it('sends the CSRF token only to our own API', async () => {
    await load({})
    const post = TestBed.inject(UiApiService).post('plans/form/')
    const request = http.expectOne('/ui-api/plans/form/')
    expect(request.request.headers.get('X-CSRFToken')).toBe('one')
    request.flush({})
    await post

    const rpc = TestBed.inject(RpcService).call('A.b', [])
    const other = http.expectOne('/json-rpc/')
    expect(other.request.headers.has('X-CSRFToken')).toBe(false)
    other.flush({ result: 1 })
    expect(await rpc).toBe(1)
  })

  it('retries once with a new CSRF token', async () => {
    await load({})
    const post = TestBed.inject(UiApiService).post<{ id: number }>('plans/form/')
    http.expectOne('/ui-api/plans/form/').flush('<html>CSRF</html>', { status: 403, statusText: 'x' })
    http.expectOne('/ui-api/bootstrap/').flush({ permissions: [], messages: [], csrfToken: 'two' })
    await tick()
    const retry = http.expectOne('/ui-api/plans/form/')
    expect(retry.request.headers.get('X-CSRFToken')).toBe('two')
    retry.flush({ id: 5 })
    expect(await post).toEqual({ id: 5 })
  })

  it('wraps a dictionary inside a list and unescapes the result', async () => {
    const result = TestBed.inject(RpcService).call('TestPlan.filter', { pk: 1 })
    const request = http.expectOne('/json-rpc/')
    expect(request.request.body).toMatchObject({ method: 'TestPlan.filter', params: [{ pk: 1 }] })
    request.flush({ result: [{ name: 'a &amp; b' }] })
    expect(await result).toEqual([{ name: 'a & b' }])
  })

  it('reports RPC errors regardless of the HTTP status', async () => {
    const result = TestBed.inject(RpcService).call('A.b', [])
    http.expectOne('/json-rpc/').flush({ error: { code: -32603, message: 'bad' } }, { status: 500, statusText: 'x' })
    await expect(result).rejects.toEqual(new RpcError('bad', -32603))
  })

  it('checks the session after an RPC authentication error', async () => {
    const result = TestBed.inject(RpcService).call('A.b', [])
    result.catch(() => undefined)
    http.expectOne('/json-rpc/').flush({ error: { code: -32098, message: 'x' } })
    await tick()
    http.expectOne('/ui-api/bootstrap/').flush({ error: 'x' }, { status: 401, statusText: 'x' })
    await tick()
    expect(redirect).toHaveBeenCalledOnce()
  })

  it('permissionGuard() shows the error page', async () => {
    await load({ permissions: ['testplans.add_testplan'] })
    const run = (name: string) => TestBed.runInInjectionContext(
      () => permissionGuard(name)(null as never, null as never)
    )
    expect(run('testplans.add_testplan')).toBe(true)
    const denied = run('testplans.view_testplan') as RedirectCommand
    expect(denied.redirectTo.toString()).toBe('/forbidden')
    expect(denied.navigationBehaviorOptions?.skipLocationChange).toBe(true)
  })
})

describe('PopupService', () => {
  interface Legacy {
    addTestCases?: (ids: (number | string)[], sender: object) => void
    dismissAddRelatedObjectPopup?: (win: object, id: string, name: string) => void
  }
  const legacy = window as unknown as Legacy
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  afterAll(() => open.mockRestore())

  it('receives test cases', () => {
    const service = new PopupService()
    const callback = vi.fn()
    const close = vi.fn()
    service.searchTestCases(callback)
    legacy.addTestCases?.(['1', 2], { close })
    expect(callback).toHaveBeenCalledWith([1, 2])
    expect(close).toHaveBeenCalled()
  })

  it('calls the callback of the window which was closed', () => {
    const service = new PopupService()
    const [one, two] = [vi.fn(), vi.fn()]
    service.addRelated('one', '/x/', one)
    service.addRelated('two', '/x/', two)
    legacy.dismissAddRelatedObjectPopup?.({ name: 'one', close: vi.fn() }, '7', 'Seven')
    expect(one).toHaveBeenCalledWith(7, 'Seven')
    expect(two).not.toHaveBeenCalled()
  })

  it('cleans up', () => {
    const service = new PopupService()
    service.searchTestCases(vi.fn())
    service.clear()
    expect(legacy.addTestCases).toBeUndefined()
  })
})

describe('dropTrailingSlash', () => {
  it.each([
    ['/', '/'],
    ['/case/7/', '/case/7'],
    ['/case/7', '/case/7'],
    ['/cases/search/?product=1', '/cases/search?product=1'],
    ['/plan/1/edit/#top', '/plan/1/edit#top'],
    ['/plan/search/?name=a/', '/plan/search?name=a/']
  ])('%s', (url, expected) => {
    expect(dropTrailingSlash(url)).toBe(expected)
  })
})

describe('router with URLs which end with a slash', () => {
  @Component({ template: 'plan detail' }) class PlanDetailStub {}
  @Component({ template: 'plan search' }) class PlanSearchStub {}
  @Component({ template: 'case detail' }) class CaseDetailStub {}
  @Component({ template: 'case edit' }) class CaseEditStub {}
  @Component({ template: 'cases search' }) class CasesSearchStub {}
  @Component({ template: 'not found' }) class NotFoundStub {}

  // the shape of app.routes.ts
  const routes = [
    { path: 'plan', children: [
      { path: 'search', component: PlanSearchStub },
      { path: ':id', component: PlanDetailStub },
      { path: ':id/:slug', component: PlanDetailStub }
    ] },
    { path: 'case', children: [
      { path: ':id/edit', component: CaseEditStub },
      { path: ':id', component: CaseDetailStub }
    ] },
    { path: 'cases', children: [{ path: 'search', component: CasesSearchStub }] },
    { path: '**', component: NotFoundStub }
  ]

  it.each([
    ['/case/7/', 'case detail'],
    ['/case/7/edit/', 'case edit'],
    ['/cases/search/?product=1', 'cases search'],
    ['/plan/search/', 'plan search'],
    ['/plan/7/', 'plan detail']
  ])('%s', async (url, text) => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: UrlSerializer, useClass: SlashlessUrlSerializer }]
    })
    const harness = await RouterTestingHarness.create(url)
    expect((harness.routeNativeElement as HTMLElement).textContent).toBe(text)
  })
})
