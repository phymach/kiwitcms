import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { MarkdownView } from './markdown-view'
import { TPipe } from './t.pipe'

export interface BugLink { id: number, url: string }
export interface BugDetails { title: string, description: string }

@Component({
  selector: 'app-bugs-card',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MarkdownView, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Bugs' | t }}</h2>
        @for (link of links(); track link.id) {
          <div class="item">
            <a [href]="link.url">{{ link.url }}</a>
            <button matIconButton type="button" (click)="toggle(link.url)" [title]="'more information' | t"
              [attr.aria-label]="'more information' | t" [attr.aria-expanded]="open().has(link.url)">
              <mat-icon>info</mat-icon>
            </button>
          </div>
          @if (open().has(link.url) && details().get(link.url); as info) {
            <div class="details">
              <strong>{{ info.title }}</strong>
              <app-markdown-view [html]="info.description" />
            </div>
          }
        } @empty {
          <span class="muted">{{ 'No records found' | t }}</span>
        }
      </mat-card-content>
    </mat-card>`,
  styles: `
    .item { display: flex; align-items: center; justify-content: space-between; overflow-wrap: anywhere; }
    .details { padding: 0 8px 8px; border-bottom: 1px solid #eef2ee; }`
})
export class BugsCard {
  /** argument of TestExecution.get_links */
  readonly query = input.required<object>()

  readonly links = signal<BugLink[]>([])
  readonly open = signal<ReadonlySet<string>>(new Set())
  readonly details = signal<ReadonlyMap<string, BugDetails>>(new Map())

  private readonly rpc = inject(RpcService)
  private readonly notify = inject(NotifyService)

  constructor() {
    effect(() => {
      const query = this.query()
      untracked(() => {
        this.links.set([])
        void this.load(query)
      })
    })
  }

  private readonly pending = new Map<string, Promise<void>>()
  private loads = 0

  /** Details are requested once; a failed request is forgotten, so that it can be retried */
  toggle(url: string): Promise<void> {
    const open = new Set(this.open())
    if (open.delete(url)) {
      this.open.set(open)
      return Promise.resolve()
    }
    open.add(url)
    this.open.set(open)
    if (this.details().has(url)) {
      return Promise.resolve()
    }
    let request = this.pending.get(url)
    if (!request) {
      request = this.fetch(url)
      this.pending.set(url, request)
    }
    return request
  }

  private async fetch(url: string): Promise<void> {
    try {
      const info = await this.rpc.call<BugDetails>('Bug.details', [url])
      this.details.update(cache => new Map(cache).set(url, { title: info?.title ?? '', description: info?.description ?? '' }))
    } catch (error) {
      const open = new Set(this.open())
      open.delete(url)
      this.open.set(open)
      this.notify.failure(error)
    } finally {
      this.pending.delete(url)
    }
  }

  /** only the result of the latest request is used */
  private async load(query: object): Promise<void> {
    const load = ++this.loads
    try {
      const links = await this.rpc.call<BugLink[]>('TestExecution.get_links', query)
      if (load === this.loads) {
        this.links.set(links)
      }
    } catch (error) {
      if (load === this.loads) {
        this.notify.failure(error)
      }
    }
  }
}
