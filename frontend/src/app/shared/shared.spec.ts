import { ServerClock } from '../layout/clock'
import { sendToOpener } from '../core/popup.service'
import { isInternal } from './app-link'
import { toCsv } from './table-export'
import { Column, buildForest, flatten, sortRows } from './table-model'
import { uniqueTags } from './tags-card'

describe('table', () => {
  const rows = [
    { id: 1, parent: 99 }, { id: 2, parent: 1 }, { id: 3, parent: null }, { id: 4, parent: 2 }, { id: 5, parent: 5 }
  ]

  it('rows whose parent is missing are at the top', () => {
    expect(buildForest(rows).roots.map(row => row.id)).toEqual([1, 3, 5])
  })

  it('shows only children of expanded rows', () => {
    const forest = buildForest(rows)
    const show = (ids: number[]) => flatten(forest.roots, forest, id => ids.includes(id)).map(v => [v.row.id, v.depth])
    expect(show([])).toEqual([[1, 0], [3, 0], [5, 0]])
    expect(show([1])).toEqual([[1, 0], [2, 1], [3, 0], [5, 0]])
    expect(show([1, 2])).toEqual([[1, 0], [2, 1], [4, 2], [3, 0], [5, 0]])
  })

  it('sorts by text or number, without changing the original', () => {
    const text: Column<{ id: number }> = { key: 'id', label: '', text: row => String(row.id) }
    const items = [{ id: 10 }, { id: 9 }]
    expect(sortRows(items, text, true).map(i => i.id)).toEqual([10, 9])
    expect(sortRows(items, { ...text, sortBy: row => row.id }, true).map(i => i.id)).toEqual([9, 10])
    expect(sortRows(items, { ...text, sortBy: row => row.id }, false).map(i => i.id)).toEqual([10, 9])
    expect(items[0].id).toBe(10)
  })

  it('escapes CSV', () => {
    expect(toCsv([['a', 'b"c'], ['d,e', 'f\ng']])).toBe('﻿"a","b""c"\r\n"d,e","f\ng"\r\n')
  })
})

it('clock shows the time of the server', () => {
  const clock = new ServerClock('2026-01-02T23:58:00', 1000)
  expect(clock.time(1000)).toBe('23:58')
  expect(clock.time(1000 + 7 * 60_000)).toBe('0:05')
})

it('only the pages of this application are internal', () => {
  expect(isInternal('/plan/1/')).toBe(true)
  expect(isInternal('/case/1/')).toBe(true)
  expect(isInternal('/cases/search/')).toBe(true)
  expect(isInternal('/runs/1/')).toBe(false)
  expect(isInternal('/casework/')).toBe(false)
  expect(isInternal('https://example.com/plan/')).toBe(false)
})

describe('sendToOpener', () => {
  it('passes the IDs and the window', () => {
    const addTestCases = vi.fn()
    const win = { opener: { addTestCases } } as unknown as Window
    expect(sendToOpener([1, 2], win)).toBe(true)
    expect(addTestCases).toHaveBeenCalledWith([1, 2], win)
  })
  it('no opener', () => {
    expect(sendToOpener([1], { opener: null } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: { closed: true } } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: {} } as unknown as Window)).toBe(false)
  })
  it('never throws', () => {
    const win = { get opener() { throw new Error('cross-origin') } } as unknown as Window
    expect(sendToOpener([1], win)).toBe(false)
  })
})

it('tags are unique', () => {
  expect(uniqueTags([{ id: 2, name: 'b' }, { id: 1, name: 'a' }, { id: 2, name: 'b' }]))
    .toEqual([{ id: 1, name: 'a' }, { id: 2, name: 'b' }])
})
