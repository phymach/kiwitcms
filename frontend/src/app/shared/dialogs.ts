import { ChangeDetectionStrategy, Component, Injectable, inject, signal } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog'
import { MatFormFieldModule } from '@angular/material/form-field'
import { MatInputModule } from '@angular/material/input'
import { firstValueFrom } from 'rxjs'
import { TPipe } from './t.pipe'

@Component({
  selector: 'app-confirm-dialog',
  imports: [MatButtonModule, MatDialogModule, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-dialog-content>{{ text }}</mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" [mat-dialog-close]="false">{{ 'Cancel' | t }}</button>
      <button matButton="filled" type="button" [mat-dialog-close]="true">{{ 'Yes' | t }}</button>
    </mat-dialog-actions>`
})
export class ConfirmDialog {
  readonly text = inject<string>(MAT_DIALOG_DATA)
}

@Component({
  selector: 'app-prompt-dialog',
  imports: [MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-dialog-content>
      <mat-form-field>
        <mat-label>{{ text }}</mat-label>
        <input matInput cdkFocusInitial [value]="value()" (input)="value.set($any($event.target).value)"
          (keydown.enter)="save()">
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" mat-dialog-close>{{ 'Cancel' | t }}</button>
      <button matButton="filled" type="button" [disabled]="!value().trim()" (click)="save()">{{ 'Save' | t }}</button>
    </mat-dialog-actions>`,
  styles: 'mat-form-field { width: 100%; min-width: 320px; margin-top: 8px; }'
})
export class PromptDialog {
  readonly text = inject<string>(MAT_DIALOG_DATA)
  readonly value = signal('')
  private readonly ref = inject(MatDialogRef)

  save(): void {
    const value = this.value().trim()
    if (value) {
      this.ref.close(value)
    }
  }
}

@Injectable({ providedIn: 'root' })
export class Dialogs {
  private readonly dialog = inject(MatDialog)

  async confirm(text: string): Promise<boolean> {
    return (await firstValueFrom(this.dialog.open(ConfirmDialog, { data: text }).afterClosed())) === true
  }

  async prompt(text: string): Promise<string> {
    return (await firstValueFrom(this.dialog.open(PromptDialog, { data: text }).afterClosed())) || ''
  }
}
