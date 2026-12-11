import { HttpErrorResponse } from '@angular/common/http'
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { MatButtonModule } from '@angular/material/button'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { MatSlideToggleModule } from '@angular/material/slide-toggle'
import { ActivatedRoute, Router } from '@angular/router'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { PageService } from '../core/page.service'
import { ErrorPage } from '../errors/error-page'
import { errorStatus } from '../errors/status'
import { TPipe } from '../shared/t.pipe'
import { CasesApi } from './cases.api'
import { CaseCloneData } from './cases.models'

/** the toggles are all on by default, returns the IDs which are still on, in the same order */
export function checkedIds(items: { id: number }[], unchecked: ReadonlySet<number>): number[] {
  return items.filter(item => !unchecked.has(item.id)).map(item => item.id)
}

function toggled(set: ReadonlySet<number>, id: number, checked: boolean): Set<number> {
  const next = new Set(set)
  if (checked) {
    next.delete(id)
  } else {
    next.add(id)
  }
  return next
}

@Component({
  selector: 'app-case-clone',
  imports: [MatButtonModule, MatProgressBarModule, MatSlideToggleModule, ErrorPage, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-clone.html'
})
export class CaseClone implements OnInit {
  readonly data = signal<CaseCloneData | null>(null)
  readonly status = signal(0)
  readonly busy = signal(false)
  /** while the data is being loaded */
  readonly loading = signal(true)
  readonly uncheckedCases = signal<ReadonlySet<number>>(new Set())
  readonly uncheckedPlans = signal<ReadonlySet<number>>(new Set())

  private readonly api = inject(CasesApi)
  private readonly i18n = inject(I18nService)
  private readonly notify = inject(NotifyService)
  private readonly page = inject(PageService)
  private readonly route = inject(ActivatedRoute)
  private readonly router = inject(Router)
  /** to ignore the answers of the older requests */
  private loads = 0

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(query => {
      void this.load(query.getAll('c'))
    })
  }

  ngOnInit(): void {
    this.page.setTitle(this.i18n.t('Clone TestCase'))
  }

  toggleCase(id: number, checked: boolean): void {
    this.uncheckedCases.update(set => toggled(set, id, checked))
  }

  togglePlan(id: number, checked: boolean): void {
    this.uncheckedPlans.update(set => toggled(set, id, checked))
  }

  async clone(): Promise<void> {
    const data = this.data()
    if (!data || this.busy()) {
      return
    }
    const cases = checkedIds(data.cases, this.uncheckedCases())
    if (!cases.length) {
      this.notify.error(this.i18n.t('At least one TestCase is required'))
      return
    }

    this.busy.set(true)
    try {
      const { url, message } = await this.api.clone(cases, checkedIds(data.plans, this.uncheckedPlans()))
      if (message) {
        this.notify.info(message)
      }
      await this.router.navigateByUrl(url)
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 400 && error.error?.errors) {
        this.notify.error((Object.values(error.error.errors) as string[][]).flat().join(' '))
      } else {
        this.notify.failure(error)
      }
    } finally {
      this.busy.set(false)
    }
  }

  private async load(ids: string[]): Promise<void> {
    const current = ++this.loads
    this.loading.set(true)
    try {
      const data = await this.api.cloneData(ids)
      if (current !== this.loads) {
        return
      }
      this.uncheckedCases.set(new Set())
      this.uncheckedPlans.set(new Set())
      this.status.set(0)
      this.data.set(data)
    } catch (error) {
      if (current === this.loads) {
        this.status.set(errorStatus(error))
      }
    } finally {
      if (current === this.loads) {
        this.loading.set(false)
      }
    }
  }
}
