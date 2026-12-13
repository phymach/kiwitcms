import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, output, signal } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { MatAutocompleteModule } from '@angular/material/autocomplete'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatInputModule } from '@angular/material/input'
import { Subject, debounceTime, from, map, of, switchMap } from 'rxjs'
import { NotifyService } from '../core/notify.service'
import { Option } from '../core/models'

@Component({
  selector: 'app-autocomplete',
  imports: [MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-form-field subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      <input matInput type="text" maxlength="255" [value]="text()" [matAutocomplete]="auto"
        (input)="onInput($any($event.target).value)" (keydown.enter)="onEnter($event)">
      <mat-autocomplete #auto="matAutocomplete" [displayWith]="display" (optionSelected)="onSelect($event.option.value)">
        @for (option of options(); track option.id) {
          <mat-option [value]="option">{{ option.name }}</mat-option>
        }
      </mat-autocomplete>
    </mat-form-field>`,
  styles: 'mat-form-field { width: 100%; }'
})
export class Autocomplete {
  readonly label = input.required<string>()
  readonly search = input.required<(text: string) => Promise<Option[]>>()
  readonly value = input('')
  readonly minLength = input(1)
  /** a picked suggestion doesn't replace the text, when it is only a hint */
  readonly keepText = input(false)

  /** a suggestion was selected */
  readonly picked = output<Option>()
  /** the text was changed by typing */
  readonly typed = output<string>()
  /** Enter was pressed while no suggestion is highlighted */
  readonly entered = output<string>()

  readonly text = linkedSignal(() => this.value())
  readonly options = signal<Option[]>([])
  readonly display = (option: Option | string | null) =>
    typeof option === 'string' ? option : this.keepText() ? this.text() : option?.name ?? ''

  private readonly queries = new Subject<string>()

  constructor() {
    const notify = inject(NotifyService)
    this.queries.pipe(
      debounceTime(300),
      // also ignores the results of previous searches
      switchMap(query => query.length < this.minLength()
        ? of([])
        : from(this.search()(query).catch(error => {
          notify.failure(error)
          return []
        }))),
      map(options => options.slice(0, 100)),
      takeUntilDestroyed()
    ).subscribe(options => this.options.set(options))
  }

  onInput(text: string): void {
    this.text.set(text)
    this.typed.emit(text)
    this.queries.next(text.trim())
  }

  onSelect(option: Option): void {
    if (!this.keepText()) {
      this.text.set(option.name)
    }
    this.options.set([])
    this.picked.emit(option)
  }

  onEnter(event: Event): void {
    // MatAutocomplete calls this when selecting a suggestion
    if (!event.defaultPrevented) {
      event.preventDefault()
      this.entered.emit(this.text().trim())
    }
  }

  clear(): void {
    this.text.set('')
    this.options.set([])
    this.queries.next('')
  }
}
