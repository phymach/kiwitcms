import { convertToParamMap } from '@angular/router'
import { filterCases, mergeCase, queryString, sortCases } from './cases'
import { CloneCalls, CloneValues, PlanCloner } from './plan-cloner'
import { ancestors, visibleNodes } from './plan-tree'
import { autocompleteQuery } from './plans.api'
import { CaseRecord } from './plans.models'
import { formFromUrl, formToRpc, formToUrl } from './search-query'

describe('PlanCloner', () => {
  const values: CloneValues = { name: 'x', product: 1, version: 1, copy_testcases: false }
  const tree = [{ id: 10, parentId: 5 }, { id: 11, parentId: 10 }, { id: 12, parentId: 11 }]

  function setup(isTree: boolean, rows: { id: number, parentId: number | null }[], broken: { clone?: number, parent?: number } = {}) {
    const calls: CloneCalls = {
      clone: vi.fn(id => id === broken.clone ? Promise.reject(new Error('no')) : Promise.resolve(id + 100)),
      setParent: vi.fn(id => id === broken.parent ? Promise.reject(new Error('no')) : Promise.resolve()),
      failed: vi.fn()
    }
    const cloner = new PlanCloner(isTree, rows, calls)
    return { calls, broken, run: () => cloner.run(() => values) }
  }

  it('one plan', async () => {
    const { calls, run } = setup(false, [{ id: 1, parentId: 7 }])
    expect(await run()).toBe('/plan/101/')
    expect(calls.setParent).not.toHaveBeenCalled()
  })

  it('many plans', async () => {
    expect(await setup(false, [{ id: 1, parentId: null }, { id: 2, parentId: null }]).run()).toBe('/plan/search/')
  })

  it('keeps the structure of the tree', async () => {
    const { calls, run } = setup(true, tree)
    expect(await run()).toBe('/plan/110/')
    expect(vi.mocked(calls.setParent).mock.calls).toEqual([[110, 5], [111, 110], [112, 111]])
  })

  it('root without a parent', async () => {
    const { calls, run } = setup(true, [{ id: 1, parentId: null }, { id: 2, parentId: 1 }])
    await run()
    expect(vi.mocked(calls.setParent).mock.calls).toEqual([[102, 101]])
  })

  it('does not clone again what was already cloned', async () => {
    const { calls, broken, run } = setup(true, tree, { clone: 11 })
    expect(await run()).toBeNull()
    expect(calls.setParent).not.toHaveBeenCalled()
    expect(calls.failed).toHaveBeenCalledWith(11, new Error('no'))

    broken.clone = undefined
    expect(await run()).toBe('/plan/110/')
    expect(vi.mocked(calls.clone).mock.calls.map(args => args[0])).toEqual([10, 11, 12, 11])
    expect(vi.mocked(calls.setParent).mock.calls).toEqual([[110, 5], [111, 110], [112, 111]])
  })

  it('repeats only the failed change of parent', async () => {
    const { calls, broken, run } = setup(true, tree, { parent: 111 })
    expect(await run()).toBeNull()
    broken.parent = undefined
    expect(await run()).toBe('/plan/110/')
    expect(calls.clone).toHaveBeenCalledTimes(3)
    expect(vi.mocked(calls.setParent).mock.calls.map(args => args[0])).toEqual([110, 111, 112, 111])
  })
})

describe('cases', () => {
  const cases = [
    { id: 1, summary: 'Login', is_automated: true, sortkey: 20, reviewer__username: null },
    { id: 2, summary: 'logout', is_automated: false, sortkey: 10, reviewer__username: 'bob' },
    { id: 3, summary: 'Other', is_automated: false, sortkey: 100, reviewer__username: null }
  ] as CaseRecord[]
  const ids = (list: CaseRecord[]) => list.map(tc => tc.id)

  it('filter', () => {
    expect(ids(filterCases(cases, 'summary', ' LOG'))).toEqual([1, 2])
    expect(ids(filterCases(cases, 'reviewer__username', 'bob'))).toEqual([2])
    expect(filterCases(cases, 'summary', '  ')).toBe(cases)
  })

  it('sort', () => {
    expect(ids(sortCases(cases, 'sortkey', true))).toEqual([2, 1, 3])
    expect(ids(sortCases(cases, 'sortkey', false))).toEqual([3, 1, 2])
    expect(ids(cases)).toEqual([1, 2, 3])
  })

  it('merge keeps the sort key', () => {
    expect(mergeCase(cases[0], { summary: 'new' })).toMatchObject({ id: 1, summary: 'new', sortkey: 20 })
  })

  it('queryString', () => {
    expect(queryString([1, 2])).toBe('?c=1&c=2')
  })
})

describe('tree', () => {
  const node = (id: number, parentId: number | null, depth: number) => ({ id, parentId, depth, name: '' })
  const nodes = [node(1, null, 0), node(2, 1, 1), node(3, 2, 2), node(4, 1, 1)]

  it('ancestors', () => {
    expect([...ancestors(nodes, 3)]).toEqual([2, 1])
    expect(ancestors(nodes, 1).size).toBe(0)
  })

  it('collapsing hides everything below', () => {
    const visible = (ids: number[]) => visibleNodes(nodes, new Set(ids)).map(n => n.id)
    expect(visible([])).toEqual([1])
    expect(visible([1])).toEqual([1, 2, 4])
    expect(visible([2])).toEqual([1])
    expect(visible([1, 2])).toEqual([1, 2, 3, 4])
  })
})

describe('search', () => {
  it('URL', () => {
    const form = formFromUrl(convertToParamMap({ name: 'a', product: '3', tag: ['x', 'y'] }))
    expect(form).toMatchObject({ name: 'a', product: '3', tag: 'x, y', is_active: true, author: '' })
    expect(formToUrl(form)).toMatchObject({ name: 'a', product: '3', tag: 'x, y', author: null, is_active: null })
  })

  it('RPC', () => {
    const form = formFromUrl(convertToParamMap({ is_active: '0', before: '2026-01-02', after: '2026-01-01', tag: 'x,,y ' }))
    expect(formToRpc(form)).toEqual({
      is_active: false,
      create_date__lte: '2026-01-02 23:59:59',
      create_date__gte: '2026-01-01 00:00:00',
      tag__name__in: ['x', 'y']
    })
  })

  it('autocomplete', () => {
    expect(autocompleteQuery('tp-12', 'TP', 'name')).toEqual({ pk: 12 })
    expect(autocompleteQuery(' 12 ', 'TP', 'name')).toEqual({ pk: 12 })
    expect(autocompleteQuery('ab', 'TP', 'name')).toBeNull()
    expect(autocompleteQuery('abc', 'TP', 'name')).toEqual({ name: 'abc' })
  })
})
