import { MenuItem, Option } from '../core/models'
import { Attachment } from '../shared/attachments-card'

export interface TreeNode {
  id: number
  name: string
  parentId: number | null
  depth: number
}

export interface PlanDetailData {
  id: number
  name: string
  html: string
  isActive: boolean
  createDate: string
  extraLink: string | null
  author: { id: number, username: string }
  product: Option
  version: string
  type: string
  tree: TreeNode[]
  activeRuns: { id: number, summary: string }[]
  attachments: Attachment[]
  caseStatuses: { id: number, name: string, isConfirmed: boolean }[]
  priorities: { id: number, value: string }[]
  menu: MenuItem[]
}

export interface PlanValues {
  name: string
  product: number | null
  product_version: number | null
  type: number | null
  parent: number | null
  extra_link: string
  text: string
  is_active: boolean
}

export interface NotifyValues {
  auto_to_plan_author: boolean
  auto_to_case_owner: boolean
  auto_to_case_default_tester: boolean
  notify_on_plan_update: boolean
  notify_on_case_update: boolean
}

export interface PlanFormData {
  values: PlanValues
  parentName: string | null
  notify: NotifyValues
  products: Option[]
  versions: Option[]
  types: Option[]
}

export interface CloneRow {
  id: number
  name: string
  treePrefix: string
  parentId: number | null
  cloneName: string
  product: number
  version: number
}

export interface CloneData {
  isTree: boolean
  rows: CloneRow[]
  products: Option[]
  versions: Record<number, Option[]>
}

export interface SearchOptions {
  products: Option[]
  types: Option[]
  versions: Option[]
}

/** TestPlan.filter */
export interface PlanRecord {
  id: number
  name: string
  create_date: string
  is_active: boolean
  product__name: string
  product_version__value: string
  type__name: string
  author__username: string
  parent: number | null
  children__count: number
}

/** TestCase.filter, augmented with sortkey */
export interface CaseRecord {
  id: number
  summary: string
  text: string
  notes: string
  is_automated: boolean
  case_status: number
  case_status__name: string
  priority: number
  priority__value: string
  category__name: string
  author__username: string
  default_tester__username: string | null
  reviewer__username: string | null
  sortkey: number
}
