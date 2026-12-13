import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal, viewChild } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatIconModule } from '@angular/material/icon'
import { BootstrapService } from '../core/bootstrap.service'
import { Option } from '../core/models'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { formatDate } from '../shared/files'
import { MarkdownEditor } from '../shared/markdown-editor'
import { MarkdownView } from '../shared/markdown-view'
import { uniqueTags } from '../shared/tags-card'
import { TPipe } from '../shared/t.pipe'
import { CaseRecord } from './plans.models'

interface CommentRecord {
  id: number
  comment: string
  user_name: string
  submit_date: string
  html: string
}

/** What is shown when a test case is expanded */
@Component({
  selector: 'app-plan-case-row',
  imports: [MatButtonModule, MatIconModule, MarkdownEditor, MarkdownView, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-case-row.html',
  styles: `
    :host { display: block; padding: 8px 16px 16px 48px; background: #fafcfa; }
    .columns { display: grid; grid-template-columns: 3fr 1fr; gap: 16px; }
    .notes { white-space: pre-wrap; overflow-wrap: anywhere; }
    h3 { font-size: 14px; margin: 12px 0 4px; }
    .comment { border-bottom: 1px solid #dde3dd; padding: 4px 0; }
    @media (max-width: 959px) { :host { padding-left: 16px; } .columns { grid-template-columns: 1fr; } }`
})
export class PlanCaseRow implements OnInit {
  readonly testCase = input.required<CaseRecord>()
  readonly confirmed = input.required<boolean>()

  readonly html = signal('')
  readonly attachments = signal<{ url: string, name: string }[]>([])
  readonly components = signal<Option[]>([])
  readonly tags = signal<Option[]>([])
  readonly comments = signal<CommentRecord[]>([])
  readonly newComment = signal('')
  readonly posting = signal(false)

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)
  private readonly bootstrap = inject(BootstrapService)
  private readonly editor = viewChild(MarkdownEditor)

  // comments are used only during review
  readonly canComment = computed(() => !this.confirmed() && this.bootstrap.can('django_comments.add_comment'))
  readonly canDelete = computed(() => !this.confirmed() && this.bootstrap.can('django_comments.delete_comment'))
  readonly date = formatDate

  ngOnInit(): void {
    const { id, text } = this.testCase()

    void this.load(async () => this.html.set(await this.render(text)))
    void this.load(async () => {
      const result = await this.rpc.call<{ url: string }[]>('TestCase.list_attachments', [id])
      this.attachments.set(result.map(({ url }) => ({ url, name: fileName(url) })))
    })
    void this.load(async () => this.components.set(await this.rpc.call<Option[]>('Component.filter', { cases: id })))
    void this.load(async () => this.tags.set(uniqueTags(await this.rpc.call<Option[]>('Tag.filter', { case: id }))))
    void this.load(async () => {
      const result = await this.rpc.call<CommentRecord[]>('TestCase.comments', [id])
      this.comments.set(await Promise.all(result.map(comment => this.withHtml(comment))))
    })
  }

  async post(): Promise<void> {
    const text = this.newComment().trim()
    if (!text || this.posting()) {
      return
    }

    this.posting.set(true)
    await this.load(async () => {
      const comment = await this.rpc.call<CommentRecord>('TestCase.add_comment', [this.testCase().id, text])
      this.editor()?.clear()
      this.newComment.set('')
      const withHtml = await this.withHtml(comment)
      this.comments.update(comments => [...comments, withHtml])
    })
    this.posting.set(false)
  }

  async remove(comment: CommentRecord): Promise<void> {
    await this.load(async () => {
      await this.rpc.call('TestCase.remove_comment', [this.testCase().id, comment.id])
      this.comments.update(comments => comments.filter(({ id }) => id !== comment.id))
    })
  }

  private async withHtml(comment: CommentRecord): Promise<CommentRecord> {
    return { ...comment, html: await this.render(comment.comment) }
  }

  private async render(markdown: string | null): Promise<string> {
    return markdown ? this.rpc.call<string>('Markdown.render', [markdown]) : ''
  }

  private async load(action: () => Promise<void>): Promise<void> {
    try {
      await action()
    } catch (error) {
      this.notify.failure(error)
    }
  }
}

function fileName(url: string): string {
  const name = url.split('/').pop() ?? url
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}
