import { TestBed } from '@angular/core/testing'
import { ActivatedRouteSnapshot, Router, UrlSerializer, provideRouter } from '@angular/router'
import { routes } from '../app.routes'
import { BootstrapService } from './bootstrap.service'
import { SlashlessUrlSerializer } from './slash-location.strategy'

// the real routes of the application, see also core.spec.ts
describe('routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: UrlSerializer, useClass: SlashlessUrlSerializer },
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
    ['/plan/1/edit/x/', ['**']],
    ['/case/7/', ['case', ':id']],
    ['/case/7/edit/', ['case', ':id/edit']],
    ['/cases/new/?from_plan=1', ['cases', 'new']],
    ['/cases/clone/?c=1', ['cases', 'clone']],
    ['/cases/search/', ['cases', 'search']]
  ])('%s', async (url, expected) => {
    expect(await matched(url)).toEqual(expected)
  })
})
