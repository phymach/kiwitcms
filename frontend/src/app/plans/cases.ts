import { CaseRecord } from './plans.models'

export type CaseField = 'summary' | 'case_status__name' | 'is_automated' | 'priority__value' | 'category__name' |
  'author__username' | 'default_tester__username' | 'reviewer__username'

/** [field, label], see toolbar_dropdown.html */
export const CASE_FIELDS: [CaseField, string][] = [
  ['summary', 'Summary'],
  ['case_status__name', 'Status'],
  ['is_automated', 'Automated'],
  ['priority__value', 'Priority'],
  ['category__name', 'Category'],
  ['author__username', 'Author'],
  ['default_tester__username', 'Default tester'],
  ['reviewer__username', 'Reviewer']
]

export function filterCases(cases: CaseRecord[], field: CaseField, text: string): CaseRecord[] {
  const needle = text.trim().toLowerCase()
  return needle ? cases.filter(tc => String(tc[field] ?? '').toLowerCase().includes(needle)) : cases
}

export function sortCases(cases: CaseRecord[], field: CaseField | 'sortkey', ascending: boolean): CaseRecord[] {
  const direction = ascending ? 1 : -1
  return [...cases].sort((a, b) => {
    const [x, y] = [a[field] ?? '', b[field] ?? '']
    return direction * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)))
  })
}

/** TestCase.update doesn't return the sort key */
export function mergeCase(old: CaseRecord, updated: Partial<CaseRecord>): CaseRecord {
  return { ...old, ...updated, sortkey: old.sortkey }
}

export function queryString(ids: number[]): string {
  return '?' + ids.map(id => `c=${id}`).join('&')
}
