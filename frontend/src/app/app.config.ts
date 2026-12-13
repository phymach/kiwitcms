import { LocationStrategy } from '@angular/common'
import { provideHttpClient, withInterceptors } from '@angular/common/http'
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core'
import { UrlSerializer, provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router'
import { routes } from './app.routes'
import { authInterceptor } from './core/auth.interceptor'
import { BootstrapService } from './core/bootstrap.service'
import { errorInterceptor } from './core/error.interceptor'
import { I18nService } from './core/i18n.service'
import { SlashLocationStrategy, SlashlessUrlSerializer } from './core/slash-location.strategy'

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })),
    provideHttpClient(withInterceptors([errorInterceptor, authInterceptor])),
    { provide: LocationStrategy, useClass: SlashLocationStrategy },
    { provide: UrlSerializer, useClass: SlashlessUrlSerializer },
    provideAppInitializer(() => {
      const bootstrap = inject(BootstrapService)
      const i18n = inject(I18nService)

      return Promise.all([bootstrap.load(), i18n.load()]).then(
        () => undefined,
        error => {
          console.error(error)
          bootstrap.failed.set(true)
        }
      )
    })
  ]
}
