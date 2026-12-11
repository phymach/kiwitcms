import { TestBed } from '@angular/core/testing'
import { provideRouter } from '@angular/router'
import { BootstrapService } from '../core/bootstrap.service'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { DataTable } from './data-table'
import { Column } from './table-model'

interface Row { id: number, parent: number | null, name: string }

describe('DataTable selection', () => {
  const columns: Column<Row>[] = [{ key: 'id', label: 'ID', text: row => String(row.id), sortBy: row => row.id }]
  const rowsOf = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ id: i + 1, parent: null, name: `n${i + 1}` }))

  function setup(rows: Row[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BootstrapService, useValue: { data: { defaultPageSize: 20 } } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    const fixture = TestBed.createComponent(DataTable<Row>)
    fixture.componentRef.setInput('rows', rows)
    fixture.componentRef.setInput('columns', columns)
    fixture.componentRef.setInput('name', 'rows')
    fixture.detectChanges()
    const table = fixture.componentInstance
    const settle = async () => { await fixture.whenStable(); fixture.detectChanges() }
    return { fixture, table, settle }
  }

  it('keeps the ticks of the first page on the second page', async () => {
    const { table, settle } = setup(rowsOf(45))
    table.toggleSelected(1)
    table.toggleSelected(2)
    table.onPage({ pageIndex: 1, pageSize: 20, length: 45 })
    await settle()
    table.toggleSelected(25)
    await settle()
    expect(table.selectedIds()).toEqual([1, 2, 25])
  })

  it('keeps the ticks when sorting', async () => {
    const { table, settle } = setup(rowsOf(45))
    table.toggleSelected(3)
    table.sort(columns[0])
    expect(table.ascending()).toBe(false)
    await settle()
    expect(table.selectedIds()).toEqual([3])
  })

  it('the header checkbox selects every row and clears them', async () => {
    const { table, settle } = setup(rowsOf(45))
    expect(table.someSelected()).toBe(false)
    table.toggleSelected(1)
    await settle()
    expect(table.someSelected()).toBe(true)
    expect(table.allSelected()).toBe(false)
    table.toggleAll()
    await settle()
    expect(table.selectedIds().length).toBe(45)
    expect(table.allSelected()).toBe(true)
    expect(table.someSelected()).toBe(false)
    table.toggleAll()
    await settle()
    expect(table.selectedIds()).toEqual([])
  })

  it('a new search result drops the ids which are not in it', async () => {
    const { fixture, table, settle } = setup(rowsOf(45))
    table.toggleAll()
    await settle()
    fixture.componentRef.setInput('rows', rowsOf(5))
    await settle()
    expect(table.selectedIds().every(id => id <= 5)).toBe(true)
  })
})
