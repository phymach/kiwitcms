import { Routes } from '@angular/router'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { permissionGuard } from '../core/permission.guard'
import { PaginatorIntl } from '../shared/paginator-intl'

/** mounted under 'case', the other pages are added by later tasks */
export const caseRoutes: Routes = [
  { path: ':id', loadComponent: () => import('./case-detail').then(m => m.CaseDetail) }
]

/** mounted under 'cases' */
export const casesRoutes: Routes = [
  {
    path: 'search',
    canActivate: [permissionGuard('testcases.view_testcase')],
    providers: [{ provide: MatPaginatorIntl, useClass: PaginatorIntl }],
    loadComponent: () => import('./case-search').then(m => m.CaseSearch)
  }
]
