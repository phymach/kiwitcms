import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatInputModule } from '@angular/material/input'
import { I18nService } from '../core/i18n.service'

export interface DurationParts { days: number, hours: number, minutes: number, seconds: number }

const DAY = 86400
const HOUR = 3600
const MINUTE = 60

export function splitDuration(seconds: number | null): DurationParts {
  const total = Math.max(0, Math.floor(seconds ?? 0))
  return {
    days: Math.floor(total / DAY),
    hours: Math.floor(total % DAY / HOUR),
    minutes: Math.floor(total % HOUR / MINUTE),
    seconds: total % MINUTE
  }
}

const clean = (n: number): number => Number.isInteger(n) && n > 0 ? n : 0

/** null when every part is 0; negative and non integer parts count as 0 */
export function joinDuration(parts: DurationParts): number | null {
  const total = clean(parts.days) * DAY + clean(parts.hours) * HOUR + clean(parts.minutes) * MINUTE + clean(parts.seconds)
  return total === 0 ? null : total
}

/** '-' for no duration, otherwise [Nd ]HH:MM:SS */
export function formatDuration(seconds: number | null): string {
  if (!seconds) {
    return '-'
  }
  const { days, hours, minutes, seconds: secs } = splitDuration(seconds)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${days ? `${days}d ` : ''}${pad(hours)}:${pad(minutes)}:${pad(secs)}`
}

type Part = keyof DurationParts

const MAX = 9999 * DAY + DAY - 1

function clampDuration(seconds: number | null): number | null {
  return seconds === null ? null : Math.min(seconds, MAX)
}

function display(seconds: number | null): Record<Part, string> {
  const { days, hours, minutes, seconds: secs } = splitDuration(seconds)
  return { days: String(days), hours: String(hours), minutes: String(minutes), seconds: String(secs) }
}

@Component({
  selector: 'app-duration-input',
  imports: [MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend>{{ label() }}</legend>
      @for (field of fields; track field.key) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ field.label }}</mat-label>
          <input matInput type="number" min="0" [max]="field.max" step="1"
            [value]="shown()[field.key]" (input)="type(field.key, $any($event.target).value)" (change)="normalise()">
        </mat-form-field>
      }
    </fieldset>`,
  styles: `
    fieldset { display: flex; flex-wrap: wrap; gap: 8px; border: 0; margin: 0; padding: 0; }
    legend { padding: 0 0 4px; }
    mat-form-field { width: 100px; }`
})
export class DurationInput {
  readonly label = input.required<string>()
  readonly value = input<number | null>(null)
  readonly valueChange = output<number | null>()

  private readonly i18n = inject(I18nService)
  /** what the boxes show: while typing it is the text of the user */
  readonly shown = signal<Record<Part, string>>(display(null))
  private emitted: { value: number | null } | null = null
  readonly fields: { key: Part, label: string, max: number | null }[] = [
    { key: 'days', label: this.i18n.t('days'), max: 9999 },
    { key: 'hours', label: this.i18n.t('hours'), max: null },
    { key: 'minutes', label: this.i18n.t('minutes'), max: null },
    { key: 'seconds', label: this.i18n.t('seconds'), max: null }
  ]

  constructor() {
    effect(() => {
      const value = this.value()
      untracked(() => {
        // the value which the parent got from us comes back, it must not rewrite the text
        if (this.emitted && this.emitted.value === value) {
          return
        }
        this.emitted = null
        this.shown.set(display(value))
      })
    })
  }

  type(key: Part, text: string): void {
    const shown = { ...this.shown(), [key]: text }
    this.shown.set(shown)
    const number = (part: Part) => shown[part].trim() === '' ? 0 : Number(shown[part])
    const value = clampDuration(joinDuration({
      days: number('days'), hours: number('hours'), minutes: number('minutes'), seconds: number('seconds')
    }))
    this.emitted = { value }
    this.valueChange.emit(value)
  }

  /** shows the value which was emitted */
  normalise(): void {
    this.shown.set(display(this.emitted ? this.emitted.value : this.value()))
  }
}
