import {
  ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, effect, inject, input, signal, untracked, viewChild
} from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatDividerModule } from '@angular/material/divider'
import { MatIconModule } from '@angular/material/icon'
import { MatMenuModule } from '@angular/material/menu'
import { BootstrapService } from '../core/bootstrap.service'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { ErrorPage } from '../errors/error-page'
import { errorStatus } from '../errors/status'
import { AppLink } from '../shared/app-link'
import { AttachmentsCard } from '../shared/attachments-card'
import { formatDate } from '../shared/files'
import { MarkdownView } from '../shared/markdown-view'
import { TPipe } from '../shared/t.pipe'
import { TagsCard } from '../shared/tags-card'
import { PlanCases } from './plan-cases'
import { PlanTree } from './plan-tree'
import { PlansApi } from './plans.api'
import { PlanDetailData } from './plans.models'

/** longer documents are collapsed */
const MAX_HEIGHT = 480

@Component({
  selector: 'app-plan-detail',
  imports: [MatButtonModule, MatCardModule, MatDividerModule, MatIconModule, MatMenuModule, AppLink, AttachmentsCard,
    ErrorPage, MarkdownView, PlanCases, PlanTree, TagsCard, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-detail.html',
  styleUrl: './plan-detail.scss'
})
export class PlanDetail {
  /** from the URL */
  readonly id = input.required<string>()

  readonly plan = signal<PlanDetailData | null>(null)
  readonly status = signal(0)
  readonly expanded = signal(false)
  readonly isLong = signal(false)
  readonly date = formatDate

  readonly editUrl = computed(() => `/plan/${this.plan()?.id}/edit/`)
  readonly canEdit = computed(() => this.plan()?.menu.some(item => item.url === this.editUrl()) ?? false)
  readonly tagsQuery = computed(() => ({ plan: this.plan()?.id }))

  private readonly bootstrap = inject(BootstrapService)
  // same permission as in the pages which aren't rendered by Angular
  readonly canAddTag = this.bootstrap.can('testcases.add_testcasetag')
  readonly canRemoveTag = this.bootstrap.can('testplans.delete_testplantag')
  readonly canAttach = this.bootstrap.can('attachments.add_attachment')

  private readonly api = inject(PlansApi)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)
  private readonly document = viewChild<ElementRef<HTMLElement>>('document')

  constructor() {
    effect(() => {
      const id = Number(this.id())
      untracked(() => void this.load(id))
    })
    afterRenderEffect(() => {
      this.plan()
      this.isLong.set((this.document()?.nativeElement.scrollHeight ?? 0) > MAX_HEIGHT)
    })
  }

  async reload(): Promise<void> {
    try {
      this.plan.set(await this.api.plan(Number(this.id())))
    } catch (error) {
      this.notify.failure(error)
    }
  }

  private async load(id: number): Promise<void> {
    this.plan.set(null)
    this.status.set(0)
    this.expanded.set(false)
    try {
      const plan = await this.api.plan(id)
      if (id === Number(this.id())) {
        this.plan.set(plan)
        this.page.setTitle(`TP-${plan.id}: ${plan.name}`)
      }
    } catch (error) {
      if (id === Number(this.id())) {
        this.status.set(errorStatus(error))
      }
    }
  }
}
