import { TestBed } from '@angular/core/testing'
import { ActivatedRouteSnapshot, Router, UrlSerializer, provideRouter } from '@angular/router'
import { routes } from '../app.routes'
import { BootstrapService } from './bootstrap.service'
import { SlashUrlSerializer, removeTrailingSlash } from './slash-location.strategy'

describe('removeTrailingSlash', () => {
  it.each([
    ['/plan/1/edit/', '/plan/1/edit'],
    ['/plan/1/clone/?tree=1', '/plan/1/clone?tree=1'],
    ['/plan/search/?name=a/', '/plan/search?name=a/'],
    ['/plan/1/#x', '/plan/1#x'],
    ['/', '/'],
    ['/plan/1', '/plan/1']
  ])('%s', (url, expected) => {
    expect(removeTrailingSlash(url)).toBe(expected)
  })
})

describe('routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: UrlSerializer, useClass: SlashUrlSerializer },
        { provide: BootstrapService, useValue: { can: () => true } }
      ]
    })
  })

  async function matched(url: string): Promise<string[]> {
    const router = TestBed.inject(Router)
    expect(await router.navigateByUrl(url)).toBe(true)
    const paths: string[] = []
    let route: ActivatedRouteSnapshot | null = router.routerState.snapshot.root
    while (route) {
      if (route.routeConfig?.path) {
        paths.push(route.routeConfig.path)
      }
      route = route.firstChild
    }
    return paths
  }

  it.each([
    ['/plan/search/', ['plan', 'search']],
    ['/plan/new/', ['plan', 'new']],
    ['/plan/1/', ['plan', ':id']],
    ['/plan/1/edit/', ['plan', ':id/edit']],
    ['/plan/1/clone/', ['plan', ':id/clone']],
    ['/plan/1/clone/?tree=1', ['plan', ':id/clone']],
    ['/plan/1/some-slug', ['plan', ':id/:slug']],
    ['/plan/1/edit/x/', ['**']]
  ])('%s', async (url, expected) => {
    expect(await matched(url)).toEqual(expected)
  })
})
