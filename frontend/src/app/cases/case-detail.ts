import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core'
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
import { BugsCard } from '../shared/bugs-card'
import { formatDuration } from '../shared/duration'
import { formatDate } from '../shared/files'
import { MarkdownView } from '../shared/markdown-view'
import { PropertiesCard } from '../shared/properties-card'
import { TPipe } from '../shared/t.pipe'
import { TagsCard } from '../shared/tags-card'
import { CaseComponents } from './case-components'
import { CaseExecutions } from './case-executions'
import { CasePlans } from './case-plans'
import { CasesApi } from './cases.api'
import { CaseDetailData } from './cases.models'

@Component({
  selector: 'app-case-detail',
  imports: [MatButtonModule, MatCardModule, MatDividerModule, MatIconModule, MatMenuModule, AppLink, AttachmentsCard,
    BugsCard, CaseComponents, CaseExecutions, CasePlans, ErrorPage, MarkdownView, PropertiesCard, TagsCard, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-detail.html',
  styleUrl: './case-detail.scss'
})
export class CaseDetail {
  /** from the URL */
  readonly id = input.required<string>()

  readonly testCase = signal<CaseDetailData | null>(null)
  readonly status = signal(0)
  readonly date = formatDate
  readonly duration = formatDuration

  readonly editUrl = computed(() => `/cases/${this.testCase()?.id}/edit/`)
  readonly canEdit = computed(() => this.testCase()?.menu.some(item => item.url === this.editUrl()) ?? false)
  readonly tagsQuery = computed(() => ({ case: this.testCase()?.id }))
  readonly bugsQuery = computed(() => ({ execution__case: this.testCase()?.id, is_defect: true }))

  private readonly bootstrap = inject(BootstrapService)
  // same permissions as in the pages which aren't rendered by Angular
  readonly canAddTag = this.bootstrap.can('testcases.add_testcasetag')
  readonly canRemoveTag = this.bootstrap.can('testcases.delete_testcasetag')
  readonly canAddComponent = this.bootstrap.can('testcases.add_testcasecomponent')
  readonly canRemoveComponent = this.bootstrap.can('testcases.delete_testcasecomponent')
  readonly canAddPlan = this.bootstrap.can('testcases.add_testcaseplan')
  readonly canRemovePlan = this.bootstrap.can('testcases.delete_testcaseplan')
  readonly canAddProperty = this.bootstrap.can('testcases.add_property')
  readonly canRemoveProperty = this.bootstrap.can('testcases.delete_property')
  readonly canAttach = this.bootstrap.can('attachments.add_attachment')

  private readonly api = inject(CasesApi)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)

  constructor() {
    effect(() => {
      const id = Number(this.id())
      untracked(() => void this.load(id))
    })
  }

  async reload(): Promise<void> {
    const id = Number(this.id())
    try {
      const testCase = await this.api.case(id)
      if (id === Number(this.id())) {
        this.testCase.set(testCase)
      }
    } catch (error) {
      this.notify.failure(error)
    }
  }

  private async load(id: number): Promise<void> {
    this.testCase.set(null)
    this.status.set(0)
    try {
      const testCase = await this.api.case(id)
      if (id === Number(this.id())) {
        this.testCase.set(testCase)
        this.page.setTitle(`TC-${testCase.id}: ${testCase.summary}`)
      }
    } catch (error) {
      if (id === Number(this.id())) {
        this.status.set(errorStatus(error))
      }
    }
  }
}
