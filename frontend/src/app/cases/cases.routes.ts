import { Routes } from '@angular/router'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { permissionGuard } from '../core/permission.guard'
import { PaginatorIntl } from '../shared/paginator-intl'

/** mounted under 'case', the pages are added by later tasks */
export const caseRoutes: Routes = []

/** mounted under 'cases' */
export const casesRoutes: Routes = [
  {
    path: 'search',
    canActivate: [permissionGuard('testcases.view_testcase')],
    providers: [{ provide: MatPaginatorIntl, useClass: PaginatorIntl }],
    loadComponent: () => import('./case-search').then(m => m.CaseSearch)
  }
]
