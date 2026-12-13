import { ParamMap } from '@angular/router'

export interface SearchForm {
  name: string
  before: string
  after: string
  product: string
  product_version: string
  type: string
  author: string
  default_tester: string
  tag: string
  is_active: boolean
}

const TEXT_FIELDS = ['name', 'before', 'after', 'product', 'product_version', 'type', 'author', 'default_tester'] as const

export function splitByComma(text: string): string[] {
  return text.split(',').map(part => part.trim()).filter(Boolean)
}

export function formFromUrl(params: Pick<ParamMap, 'get' | 'getAll'>): SearchForm {
  const form = { is_active: params.get('is_active') !== '0', tag: params.getAll('tag').join(', ') } as SearchForm
  for (const field of TEXT_FIELDS) {
    form[field] = params.get(field) ?? ''
  }
  return form
}

/** null removes the parameter from the URL */
export function formToUrl(form: SearchForm): Record<string, string | null> {
  const params: Record<string, string | null> = { tag: form.tag || null, is_active: form.is_active ? null : '0' }
  for (const field of TEXT_FIELDS) {
    params[field] = form[field] || null
  }
  return params
}

/** Argument of TestPlan.filter */
export function formToRpc(form: SearchForm): Record<string, unknown> {
  const query: Record<string, unknown> = { is_active: form.is_active }
  const add = (key: string, value: string) => {
    if (value) {
      query[key] = value
    }
  }

  add('name__icontains', form.name)
  add('create_date__lte', form.before && `${form.before} 23:59:59`)
  add('create_date__gte', form.after && `${form.after} 00:00:00`)
  add('product', form.product)
  add('product_version', form.product_version)
  add('type', form.type)
  add('author__username__startswith', form.author)
  add('cases__default_tester__username__startswith', form.default_tester)

  const tags = splitByComma(form.tag)
  if (tags.length) {
    query['tag__name__in'] = tags
  }
  return query
}
