import { Routes } from '@angular/router'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { permissionGuard } from '../core/permission.guard'
import { PaginatorIntl } from '../shared/paginator-intl'
import { unsavedGuard } from '../core/unsaved.guard'

/** mounted under 'case', the other pages are added by later tasks */
export const caseRoutes: Routes = [
  {
    // the API checks permissions for this particular case
    path: ':id/edit',
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./case-form').then(m => m.CaseForm)
  },
  { path: ':id', loadComponent: () => import('./case-detail').then(m => m.CaseDetail) }
]

/** mounted under 'cases' */
export const casesRoutes: Routes = [
  {
    path: 'new',
    canActivate: [permissionGuard('testcases.add_testcase')],
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./case-form').then(m => m.CaseForm)
  },
  {
    path: 'clone',
    canActivate: [permissionGuard('testcases.add_testcase')],
    loadComponent: () => import('./case-clone').then(m => m.CaseClone)
  },
  {
    path: 'search',
    canActivate: [permissionGuard('testcases.view_testcase')],
    providers: [{ provide: MatPaginatorIntl, useClass: PaginatorIntl }],
    loadComponent: () => import('./case-search').then(m => m.CaseSearch)
  }
]
