import { Routes } from '@angular/router'
import { MatPaginatorIntl } from '@angular/material/paginator'
import { permissionGuard } from '../core/permission.guard'
import { PaginatorIntl } from '../shared/paginator-intl'

export const routes: Routes = [
  {
    path: 'search',
    canActivate: [permissionGuard('testplans.view_testplan')],
    providers: [{ provide: MatPaginatorIntl, useClass: PaginatorIntl }],
    loadComponent: () => import('./plan-search').then(m => m.PlanSearch)
  }
]
