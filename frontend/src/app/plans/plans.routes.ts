import { Routes } from '@angular/router'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { permissionGuard } from '../core/permission.guard'
import { PaginatorIntl } from '../shared/paginator-intl'
import { unsavedGuard } from '../core/unsaved.guard'

export const routes: Routes = [
  {
    path: 'search',
    canActivate: [permissionGuard('testplans.view_testplan')],
    providers: [{ provide: MatPaginatorIntl, useClass: PaginatorIntl }],
    loadComponent: () => import('./plan-search').then(m => m.PlanSearch)
  },
  {
    path: 'new',
    canActivate: [permissionGuard('testplans.add_testplan')],
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./plan-form').then(m => m.PlanForm)
  },
  {
    // the API checks permissions for this particular plan
    path: ':id/edit',
    canDeactivate: [unsavedGuard],
    loadComponent: () => import('./plan-form').then(m => m.PlanForm)
  },
  {
    path: ':id/clone',
    canActivate: [permissionGuard('testplans.add_testplan')],
    loadComponent: () => import('./plan-clone').then(m => m.PlanClone)
  },
  { path: ':id', loadComponent: () => import('./plan-detail').then(m => m.PlanDetail) },
  { path: ':id/:slug', loadComponent: () => import('./plan-detail').then(m => m.PlanDetail) }
]
