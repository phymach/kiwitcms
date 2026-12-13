import { Directive, inject, input } from '@angular/core'
import { Router } from '@angular/router'

/** Only these pages are part of this application, all others must be loaded from the server */
export function isInternal(url: string): boolean {
  return ['/plan/', '/case/', '/cases/'].some(prefix => url.startsWith(prefix))
}

@Directive({
  selector: 'a[appLink]',
  host: { '[href]': 'appLink()', '(click)': 'onClick($event)' }
})
export class AppLink {
  private readonly router = inject(Router)
  readonly appLink = input.required<string>()

  onClick(event: MouseEvent): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return
    }
    if (isInternal(this.appLink())) {
      event.preventDefault()
      void this.router.navigateByUrl(this.appLink())
    }
  }
}
