import { convertToParamMap } from '@angular/router'
import { formFromUrl, formToRpc, formToUrl, withChildPlans } from './case-search-query'

describe('case search query', () => {
  const plans = [{ id: 1, name: 'a', parent: null }, { id: 2, name: 'b', parent: 1 },
    { id: 3, name: 'c', parent: 2 }, { id: 4, name: 'd', parent: null }]
  const empty = formFromUrl(convertToParamMap({}))

  it('defaults', () => {
    expect(empty.include_product).toBe(true)
    expect(empty.include_child_tps).toBe(false)
    expect(empty.plan).toEqual([])
    expect(formToRpc(empty, plans)).toEqual({})
  })
  it('reads repeated parameters', () => {
    const form = formFromUrl(convertToParamMap({ priority: ['1', '2'], plan: '4', is_automated: 'true' }))
    expect(form.priority).toEqual(['1', '2'])
    expect(form.plan).toEqual(['4'])
  })
  it('ignores an invalid is_automated', () => {
    expect(formFromUrl(convertToParamMap({ is_automated: 'x' })).is_automated).toBe('')
  })
  it('round trip through the URL', () => {
    const form = { ...empty, summary: 'x', plan: ['1'], include_child_tps: true, include_product: false, product: '5' }
    const url = formToUrl(form)
    expect(url['include_product']).toBe('0')
    expect(url['summary']).toBe('x')
    expect(url['author']).toBeNull()
    expect(formFromUrl(convertToParamMap(JSON.parse(JSON.stringify(url, (_, v) => v ?? undefined))))).toEqual(form)
  })
  it('descendants of the selected plans', () => {
    expect(withChildPlans([1], plans)).toEqual([1, 2, 3])
    expect(withChildPlans([2, 4], plans)).toEqual([2, 4, 3])
    expect(withChildPlans([9], plans)).toEqual([9])
  })
  it('query', () => {
    expect(formToRpc({ ...empty, product: '5', before: '2026-01-02', run: '7', is_automated: 'false',
      tag: 'a, b', priority: ['1'], plan: ['1'], include_child_tps: true }, plans)).toEqual({
      category__product: '5', create_date__lte: '2026-01-02 23:59:59', executions__run__in: ['7'],
      is_automated: false, tag__name__in: ['a', 'b'], priority__in: ['1'], plan__in: [1, 2, 3]
    })
  })
  it('product only fills the lists', () => {
    expect(formToRpc({ ...empty, product: '5', include_product: false }, plans)).toEqual({})
  })
})
