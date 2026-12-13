import { Routes } from '@angular/router'
import { Forbidden } from './errors/forbidden'
import { NotFound } from './errors/not-found'

export const routes: Routes = [
  { path: 'plan', loadChildren: () => import('./plans/plans.routes').then(m => m.routes) },
  { path: 'case', loadChildren: () => import('./cases/cases.routes').then(m => m.caseRoutes) },
  { path: 'cases', loadChildren: () => import('./cases/cases.routes').then(m => m.casesRoutes) },
  { path: 'forbidden', component: Forbidden },
  { path: '**', component: NotFound }
]
