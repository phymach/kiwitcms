import { ChangeDetectionStrategy, Component, input } from '@angular/core'

/** The HTML is sanitized by Angular, in addition to what the server has done already */
@Component({
  selector: 'app-markdown-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<div class="markdown-text" [innerHTML]="html()"></div>'
})
export class MarkdownView {
  readonly html = input.required<string>()
}
