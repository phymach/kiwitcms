import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal, untracked } from '@angular/core'
import { MatButtonModule } from '@angular/material/button'
import { MatCheckboxModule } from '@angular/material/checkbox'
import { MatIconModule } from '@angular/material/icon'
import { MatMenuModule } from '@angular/material/menu'
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { BootstrapService } from '../core/bootstrap.service'
import { NotifyService } from '../core/notify.service'
import { AppLink } from './app-link'
import { TPipe } from './t.pipe'
import { Cells, exportCsv, exportExcel, exportPdf, printTable } from './table-export'
import { Column, Node, buildForest, flatten, sortRows } from './table-model'

/** Table with sorting, pagination, expandable rows, selection and export */
@Component({
  selector: 'app-data-table',
  imports: [MatButtonModule, MatCheckboxModule, MatIconModule, MatMenuModule, MatPaginatorModule, MatProgressBarModule,
    AppLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './data-table.html',
  styleUrl: './data-table.scss'
})
export class DataTable<T extends Node> {
  readonly rows = input.required<T[]>()
  readonly columns = input.required<Column<T>[]>()
  readonly name = input.required<string>()
  readonly loading = input(false)
  /** false hides the checkboxes */
  readonly selectable = input(true)

  readonly pageSize = signal(inject(BootstrapService).data.defaultPageSize)
  readonly pageSizes = [...new Set([20, 50, 100, 500, this.pageSize()])].sort((a, b) => a - b)
  // these start from scratch when there are new rows
  readonly pageIndex = linkedSignal({ source: () => this.rows(), computation: () => 0 })
  readonly expanded = linkedSignal({ source: () => this.rows(), computation: () => new Set<number>() })
  readonly selected = linkedSignal({ source: () => this.rows(), computation: () => new Set<number>() })
  readonly sortKey = signal('id')
  readonly ascending = signal(true)
  readonly hidden = signal(new Set<string>())

  readonly visibleColumns = computed(() => this.columns().filter(column => !this.hidden().has(column.key)))
  readonly forest = computed(() => {
    const forest = buildForest(this.rows())
    const column = this.columns().find(c => c.key === this.sortKey())
    return { ...forest, roots: sortRows(forest.roots, column, this.ascending()) }
  })

  readonly visible = computed(() => {
    const forest = this.forest()
    const start = this.pageIndex() * this.pageSize()
    return flatten(forest.roots.slice(start, start + this.pageSize()), forest, id => this.expanded().has(id))
  })

  /** the rows which can be selected on any page, in the order in which they are shown */
  private readonly shown = computed(() => {
    const forest = this.forest()
    return flatten(forest.roots, forest, id => this.expanded().has(id)).map(({ row }) => row.id)
  })

  readonly allSelected = computed(() => this.shown().length > 0 && this.shown().every(id => this.selected().has(id)))
  readonly someSelected = computed(() => this.selected().size > 0 && !this.allSelected())

  private readonly notify = inject(NotifyService)

  constructor() {
    // what is not in the table any more (other rows, collapsed children) can't be selected
    // but selection stays when going to another page or when sorting
    effect(() => {
      const shown = new Set(this.shown())
      untracked(() => {
        const selected = [...this.selected()].filter(id => shown.has(id))
        if (selected.length !== this.selected().size) {
          this.selected.set(new Set(selected))
        }
      })
    })
  }

  /** IDs of the selected rows on all pages, in the order in which they are shown */
  selectedIds(): number[] {
    return this.shown().filter(id => this.selected().has(id))
  }

  hasChildren(row: T): boolean {
    return this.forest().childrenOf.has(row.id)
  }

  sort(column: Column<T>): void {
    this.ascending.set(this.sortKey() === column.key ? !this.ascending() : true)
    this.sortKey.set(column.key)
    this.pageIndex.set(0)
  }

  ariaSort(column: Column<T>): string {
    return this.sortKey() !== column.key ? 'none' : this.ascending() ? 'ascending' : 'descending'
  }

  onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageSize === this.pageSize() ? event.pageIndex : 0)
    this.pageSize.set(event.pageSize)
  }

  toggleExpanded(id: number): void {
    this.expanded.update(ids => toggled(ids, id))
  }

  toggleSelected(id: number): void {
    this.selected.update(ids => toggled(ids, id))
  }

  toggleAll(): void {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.shown()))
  }

  toggleColumn(key: string): void {
    this.hidden.update(keys => toggled(keys, key))
  }

  async export(format: 'csv' | 'excel' | 'pdf' | 'print'): Promise<void> {
    const write = { csv: exportCsv, excel: exportExcel, pdf: exportPdf, print: printTable }[format]
    try {
      await write(this.cells(), this.name())
    } catch (error) {
      this.notify.failure(error)
    }
  }

  private cells(): Cells {
    const columns = this.visibleColumns()
    const forest = this.forest()
    return [
      columns.map(column => column.label),
      ...flatten(forest.roots, forest, () => true).map(({ row }) => columns.map(column => column.text(row)))
    ]
  }
}

function toggled<V>(values: Set<V>, value: V): Set<V> {
  const result = new Set(values)
  if (!result.delete(value)) {
    result.add(value)
  }
  return result
}
