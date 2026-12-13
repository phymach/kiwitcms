import { Injectable, inject } from '@angular/core'
import { Option } from '../core/models'
import { RpcService } from '../core/rpc.service'
import { UiApiService } from '../core/ui-api.service'
import { CaseRecord, CloneData, NotifyValues, PlanDetailData, PlanFormData, PlanRecord, PlanValues, SearchOptions } from './plans.models'

/** Accepts TP-123, 123 or a part of the name, at least 3 characters long */
export function autocompleteQuery(text: string, prefix: string, field: string): object | null {
  const query = text.trim().replace(new RegExp(`^${prefix}-`, 'i'), '')
  if (/^\d+$/.test(query)) {
    return { pk: Number(query) }
  }
  return query.length >= 3 ? { [field]: query } : null
}

@Injectable({ providedIn: 'root' })
export class PlansApi {
  private readonly api = inject(UiApiService)
  private readonly rpc = inject(RpcService)

  searchOptions(product: string): Promise<SearchOptions> {
    return this.api.get('plans/search-options/', product ? { product } : {})
  }

  plan(id: number): Promise<PlanDetailData> {
    return this.api.get(`plans/${id}/`)
  }

  form(id: number | null): Promise<PlanFormData> {
    return this.api.get(this.formPath(id))
  }

  save(id: number | null, values: PlanValues, notify: NotifyValues): Promise<{ id: number }> {
    return this.api.post(this.formPath(id), { values, notify })
  }

  cloneData(id: number, p: string[], tree: string | null): Promise<CloneData> {
    return this.api.get(`plans/${id}/clone/`, { p, ...(tree ? { tree } : {}) })
  }

  async versions(product: number): Promise<Option[]> {
    const versions = await this.rpc.call<{ id: number, value: string }[]>('Version.filter', { product })
    return versions.map(({ id, value }) => ({ id, name: value }))
  }

  async findPlans(text: string): Promise<Option[]> {
    const query = autocompleteQuery(text, 'TP', 'name__icontains')
    const plans = query ? await this.rpc.call<PlanRecord[]>('TestPlan.filter', query) : []
    return plans.map(({ id, name }) => ({ id, name: `TP-${id}: ${name}` }))
  }

  async findCases(text: string): Promise<Option[]> {
    const query = autocompleteQuery(text, 'TC', 'summary__icontains')
    const cases = query ? await this.rpc.call<CaseRecord[]>('TestCase.filter', query) : []
    return cases.map(({ id, summary }) => ({ id, name: `TC-${id}: ${summary}` }))
  }

  private formPath(id: number | null): string {
    return id === null ? 'plans/form/' : `plans/${id}/form/`
  }
}
