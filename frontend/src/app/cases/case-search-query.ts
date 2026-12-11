import { ParamMap } from '@angular/router'
import { splitByComma } from '../plans/search-query'
import { PlanOption } from './cases.models'

export interface CaseSearchForm {
  summary: string
  before: string
  after: string
  is_automated: '' | 'true' | 'false'
  product: string
  include_product: boolean
  category: string
  component: string
  plan: string[]
  include_child_tps: boolean
  priority: string[]
  case_status: string[]
  author: string
  default_tester: string
  text: string
  tag: string
  run: string
}

const TEXT_FIELDS = ['summary', 'before', 'after', 'product', 'category', 'component', 'author', 'default_tester', 'text', 'run'] as const
const LIST_FIELDS = ['plan', 'priority', 'case_status'] as const

export function formFromUrl(params: Pick<ParamMap, 'get' | 'getAll'>): CaseSearchForm {
  const automated = params.get('is_automated')
  const form = {
    is_automated: automated === 'true' || automated === 'false' ? automated : '',
    include_product: params.get('include_product') !== '0',
    include_child_tps: params.get('include_child_tps') === '1',
    tag: params.getAll('tag').join(', ')
  } as CaseSearchForm
  for (const field of TEXT_FIELDS) {
    form[field] = params.get(field) ?? ''
  }
  for (const field of LIST_FIELDS) {
    form[field] = params.getAll(field)
  }
  return form
}

/** null removes the parameter from the URL */
export function formToUrl(form: CaseSearchForm): Record<string, string | string[] | null> {
  const params: Record<string, string | string[] | null> = {
    tag: form.tag || null,
    is_automated: form.is_automated || null,
    include_product: form.include_product ? null : '0',
    include_child_tps: form.include_child_tps ? '1' : null
  }
  for (const field of TEXT_FIELDS) {
    params[field] = form[field] || null
  }
  for (const field of LIST_FIELDS) {
    params[field] = form[field].length ? form[field] : null
  }
  return params
}

/** The selected plans followed by all of their descendants */
export function withChildPlans(selected: number[], plans: PlanOption[]): number[] {
  const children = new Map<number, number[]>()
  for (const { id, parent } of plans) {
    if (parent !== null) {
      children.set(parent, [...children.get(parent) ?? [], id])
    }
  }

  const result = new Set(selected)
  const visit = (id: number) => {
    for (const child of children.get(id) ?? []) {
      if (!result.has(child)) {
        result.add(child)
        visit(child)
      }
    }
  }
  selected.forEach(visit)
  return [...result]
}

/** Argument of TestCase.filter */
export function formToRpc(form: CaseSearchForm, plans: PlanOption[]): Record<string, unknown> {
  const query: Record<string, unknown> = {}
  const add = (key: string, value: unknown) => {
    if (Array.isArray(value) ? value.length : value) {
      query[key] = value
    }
  }

  add('summary__icontains', form.summary)
  add('create_date__lte', form.before && `${form.before} 23:59:59`)
  add('create_date__gte', form.after && `${form.after} 00:00:00`)
  add('category__product', form.include_product && form.product)
  add('category', form.category)
  add('component', form.component)
  add('priority__in', form.priority)
  add('case_status__in', form.case_status)
  add('author__username__startswith', form.author)
  add('default_tester__username__startswith', form.default_tester)
  add('executions__run__in', form.run && [form.run])
  add('text__icontains', form.text)
  add('tag__name__in', splitByComma(form.tag))

  const selected = form.plan.map(Number)
  if (selected.length) {
    query['plan__in'] = form.include_child_tps ? withChildPlans(selected, plans) : selected
  }
  if (form.is_automated) {
    query['is_automated'] = form.is_automated === 'true'
  }
  return query
}
