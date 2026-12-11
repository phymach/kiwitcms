import { ChangeDetectionStrategy, Component, ViewEncapsulation, WritableSignal, input, signal } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCardModule } from '@angular/material/card'
import { MatIconModule } from '@angular/material/icon'
import { AppLink } from '../shared/app-link'
import { formatDate } from '../shared/files'
import { TPipe } from '../shared/t.pipe'
import { CaseDetailData } from './cases.models'

@Component({
  selector: 'app-case-executions',
  imports: [MatButtonModule, MatCardModule, MatIconModule, AppLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // status.icon is the name of a Font Awesome class, which is not loaded by any other page
  encapsulation: ViewEncapsulation.None,
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'Executions' | t }}</h2>
        @for (group of groups(); track group.plan.id) {
          <div class="exec-plan">
            <div class="exec-head">
              <button matIconButton type="button" (click)="toggle(plans, group.plan.id)"
                [attr.aria-expanded]="plans().has(group.plan.id)" [attr.aria-label]="((plans().has(group.plan.id) ? 'Show less' : 'Show more') | t) + ' TP-' + group.plan.id">
                <mat-icon>{{ plans().has(group.plan.id) ? 'expand_less' : 'expand_more' }}</mat-icon>
              </button>
              <a [appLink]="'/plan/' + group.plan.id + '/'">TP-{{ group.plan.id }}: {{ group.plan.name }}</a>
            </div>
            @if (plans().has(group.plan.id)) {
              @for (execution of group.executions; track execution.id) {
                <div class="exec">
                  <div class="exec-row">
                    @if (execution.bugs.length || execution.comments.length) {
                      <button matIconButton type="button" (click)="toggle(details, execution.id)"
                        [attr.aria-expanded]="details().has(execution.id)" [attr.aria-label]="((details().has(execution.id) ? 'Show less' : 'Show more') | t) + ' TE-' + execution.id">
                        <mat-icon>{{ details().has(execution.id) ? 'expand_less' : 'expand_more' }}</mat-icon>
                      </button>
                    } @else {
                      <span class="placeholder"></span>
                    }
                    <strong>TE-{{ execution.id }}</strong>
                    <a [appLink]="'/runs/' + execution.runId + '/'">TR-{{ execution.runId }}: {{ execution.runSummary }}</a>
                    <span class="status" [style.color]="execution.status.color">
                      <span [class]="execution.status.icon" aria-hidden="true"></span>
                      <strong>{{ execution.status.name }}</strong>
                    </span>
                    <span>{{ execution.testedBy ?? '-' }}</span>
                    <span>{{ date(execution.stopDate) || '-' }}</span>
                    @if (execution.bugs.length) {
                      <span [title]="'Bugs' | t"><span class="fa fa-bug" aria-hidden="true"></span> {{ execution.bugs.length }}</span>
                    }
                    @if (execution.comments.length) {
                      <span [title]="'Comments' | t"><span class="fa fa-comments" aria-hidden="true"></span> {{ execution.comments.length }}</span>
                    }
                  </div>
                  @if (details().has(execution.id)) {
                    <div class="exec-details">
                      @for (bug of execution.bugs; track bug) {
                        <div><span class="fa fa-bug" aria-hidden="true"></span> <a [href]="bug">{{ bug }}</a></div>
                      }
                      @for (comment of execution.comments; track $index) {
                        <div>
                          <span class="fa fa-comment" aria-hidden="true"></span> #{{ $index + 1 }}
                          {{ comment.text }}
                          <span class="muted">{{ date(comment.date) }}</span>
                        </div>
                      }
                    </div>
                  }
                </div>
              }
            }
          </div>
        } @empty {
          <span class="muted">{{ 'No records found' | t }}</span>
        }
      </mat-card-content>
    </mat-card>`,
  styleUrls: ['../../../node_modules/font-awesome/css/font-awesome.css', './case-executions.scss']
})
export class CaseExecutions {
  readonly groups = input.required<CaseDetailData['executions']>()

  /** plans and executions which are expanded */
  readonly plans = signal<ReadonlySet<number>>(new Set())
  readonly details = signal<ReadonlySet<number>>(new Set())
  readonly date = formatDate

  toggle(target: WritableSignal<ReadonlySet<number>>, id: number): void {
    const next = new Set(target())
    if (!next.delete(id)) {
      next.add(id)
    }
    target.set(next)
  }
}
