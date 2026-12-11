import { MenuItem, Option } from '../core/models'
import { Attachment } from '../shared/attachments-card'

export interface PlanOption {
  id: number
  name: string
  parent: number | null
}

export interface CaseSearchOptions {
  products: Option[]
  priorities: Option[]
  statuses: Option[]
  categories: Option[]
  components: Option[]
  plans: PlanOption[]
}

/** TestCase.filter */
export interface CaseSearchRecord {
  id: number
  summary: string
  create_date: string
  history_date: string
  is_automated: boolean
  category__name: string
  priority__value: string
  case_status__name: string
  author__username: string
  default_tester__username: string | null
}

export interface ExecutionData {
  id: number
  runId: number
  runSummary: string
  status: { name: string, icon: string, color: string }
  testedBy: string | null
  stopDate: string | null
  bugs: string[]
  comments: { text: string, date: string }[]
}

export interface CaseDetailData {
  id: number
  summary: string
  html: string
  notes: string
  author: { id: number, username: string }
  defaultTester: { id: number, username: string } | null
  product: Option
  category: string
  status: { name: string, isConfirmed: boolean }
  priority: string
  createDate: string
  setupDuration: number | null
  testingDuration: number | null
  expectedDuration: number
  isAutomated: boolean
  script: string
  arguments: string
  requirement: string
  extraLink: string | null
  executions: { plan: Option, executions: ExecutionData[] }[]
  attachments: Attachment[]
  menu: MenuItem[]
}

export interface CaseValues {
  summary: string
  default_tester: string
  product: number | null
  category: number | null
  case_status: number | null
  priority: number | null
  is_automated: boolean
  setup_duration: number | null
  testing_duration: number | null
  text: string
  script: string
  arguments: string
  requirement: string
  extra_link: string
  notes: string
}

export interface CaseNotifyValues {
  notify_on_case_update: boolean
  notify_on_case_delete: boolean
  auto_to_case_author: boolean
  auto_to_case_tester: boolean
  auto_to_run_manager: boolean
  auto_to_run_tester: boolean
  auto_to_execution_assignee: boolean
  cc_list: string
}

export interface CaseFormData {
  values: CaseValues
  notify: CaseNotifyValues
  products: Option[]
  categories: Option[]
  statuses: Option[]
  priorities: Option[]
  templates: { id: number, name: string, text: string }[]
  fromPlan: Option | null
}

export interface CaseCloneData {
  cases: { id: number, summary: string }[]
  plans: Option[]
}
