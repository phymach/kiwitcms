import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, SecurityContext, ViewEncapsulation, afterNextRender,
  inject, input, output, viewChild
} from '@angular/core'
import { DomSanitizer } from '@angular/platform-browser'
import type EasyMDE from 'easymde'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { readAsBase64 } from './files'

/** value() and autosaveId() must not change once the editor is shown */
@Component({
  selector: 'app-markdown-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    <textarea #textarea [attr.aria-label]="label()" [value]="value()"></textarea>
    <input #file type="file" hidden (change)="upload(file)">`,
  styleUrls: [
    '../../../node_modules/font-awesome/css/font-awesome.css',
    '../../../node_modules/easymde/dist/easymde.min.css',
    './markdown-editor.scss'
  ]
})
export class MarkdownEditor {
  readonly label = input('')
  readonly value = input('')
  /** what was typed is remembered, under this name, until it is saved */
  readonly autosaveId = input.required<string>()
  readonly valueChange = output<string>()

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)
  private readonly sanitizer = inject(DomSanitizer)
  private readonly textarea = viewChild.required<ElementRef<HTMLTextAreaElement>>('textarea')
  private readonly file = viewChild.required<ElementRef<HTMLInputElement>>('file')
  private editor?: EasyMDE
  private destroyed = false

  constructor() {
    afterNextRender(() => void this.init())

    // a draft which is the same as what has been saved is useless, and
    // harmful if somebody else edits the same text before it is used again
    const dropUnchanged = () => {
      if (this.editor?.value() === this.original()) {
        this.clearAutosave()
      }
    }
    window.addEventListener('pagehide', dropUnchanged)

    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('pagehide', dropUnchanged)
      this.destroyed = true
      // the user either saved the changes or confirmed that they are not needed
      this.clearAutosave()
    })
  }

  /** replaces the text, valueChange is emitted */
  setValue(text: string): void {
    this.editor?.value(text)
  }

  clear(): void {
    this.editor?.value('')
    this.clearAutosave()
  }

  async upload(element: HTMLInputElement): Promise<void> {
    const file = element.files?.[0]
    if (!file || !this.editor) {
      return
    }

    try {
      const result = await this.rpc.call<{ url: string, filename: string }>(
        'User.add_attachment', [file.name, await readAsBase64(file)]
      )
      const image = file.type.startsWith('image') ? '!' : ''
      const codemirror = this.editor.codemirror
      codemirror.replaceSelection(`${image}[${result.filename}](${result.url})\n`)
      codemirror.focus()
    } catch (error) {
      this.notify.failure(error)
    }
    // otherwise the same file can't be selected again
    element.value = ''
  }

  private async init(): Promise<void> {
    const { default: Editor } = await import('easymde')
    if (this.destroyed) {
      return
    }

    const chooseFile = () => this.file().nativeElement.click()
    const editor = new Editor({
      element: this.textarea().nativeElement,
      initialValue: this.value(),
      autoDownloadFontAwesome: false,
      spellChecker: false,
      tabSize: 4,
      indentWithTabs: false,
      status: ['autosave', 'lines', 'words', 'cursor'],
      toolbar: [
        'heading', 'bold', 'italic', 'strikethrough', '|',
        'ordered-list', 'unordered-list', 'table', 'horizontal-rule', 'code', 'quote', '|',
        'link',
        { name: 'image', action: chooseFile, className: 'fa fa-picture-o', title: 'Insert Image' },
        { name: 'file', action: chooseFile, className: 'fa fa-paperclip', title: 'Attach File' },
        '|', 'preview', 'side-by-side', 'fullscreen', '|', 'guide'
      ],
      autosave: { enabled: true, uniqueId: this.autosaveId(), delay: 5000 },
      // replaces the default, which is vulnerable to XSS
      previewRender: (text, element) => {
        void this.preview(text, element)
        return null
      }
    })
    this.editor = editor

    editor.codemirror.on('change', () => this.valueChange.emit(editor.value()))
    if (editor.value() !== this.original()) {
      // restored by autosave
      this.valueChange.emit(editor.value())
    }
  }

  private async preview(text: string, element: HTMLElement): Promise<void> {
    try {
      const html = await this.rpc.call<string>('Markdown.render', [text])
      element.classList.add('markdown-text')
      element.innerHTML = this.sanitizer.sanitize(SecurityContext.HTML, html) ?? ''
    } catch (error) {
      this.notify.failure(error)
    }
  }

  /** the editor changes all line endings to \n */
  private original(): string {
    return this.value().replace(/\r\n?/g, '\n')
  }

  private clearAutosave(): void {
    this.editor?.cleanup()
    this.editor?.clearAutosavedValue()
    // a pending autosave would bring it back
    clearTimeout((this.editor as unknown as { _autosave_timeout?: number })?._autosave_timeout)
  }
}
