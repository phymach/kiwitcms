import { Injectable, inject } from '@angular/core'
import { Option } from '../core/models'
import { RpcService } from '../core/rpc.service'
import { UiApiService } from '../core/ui-api.service'
import { CaseCloneData, CaseDetailData, CaseFormData, CaseNotifyValues, CaseSearchOptions, CaseValues } from './cases.models'

@Injectable({ providedIn: 'root' })
export class CasesApi {
  private readonly api = inject(UiApiService)
  private readonly rpc = inject(RpcService)

  searchOptions(product: string): Promise<CaseSearchOptions> {
    return this.api.get('cases/search-options/', product ? { product } : {})
  }

  case(id: number): Promise<CaseDetailData> {
    return this.api.get(`cases/${id}/`)
  }

  form(id: number | null, fromPlan: string | null): Promise<CaseFormData> {
    return this.api.get(this.formPath(id), fromPlan ? { from_plan: fromPlan } : {})
  }

  save(id: number | null, values: CaseValues, notify: CaseNotifyValues, fromPlan: number | null): Promise<{ id: number }> {
    return this.api.post(this.formPath(id), { values, notify, ...(fromPlan === null ? {} : { fromPlan }) })
  }

  cloneData(c: string[]): Promise<CaseCloneData> {
    return this.api.get('cases/clone/', { c })
  }

  clone(cases: number[], plans: number[]): Promise<{ url: string, message: string }> {
    return this.api.post('cases/clone/', { case: cases, plan: plans })
  }

  categories(product: number): Promise<Option[]> {
    return this.rpc.call<Option[]>('Category.filter', { product })
  }

  private formPath(id: number | null): string {
    return id === null ? 'cases/form/' : `cases/${id}/form/`
  }
}
