import { Injectable, inject, signal } from '@angular/core'
import { Title } from '@angular/platform-browser'

/** Title of the current page, shown at the top and in the browser tab */
@Injectable({ providedIn: 'root' })
export class PageService {
  private readonly document = inject(Title)
  readonly title = signal('')

  setTitle(title: string): void {
    this.title.set(title)
    this.document.setTitle(`Kiwi TCMS - ${title}`)
  }
}
