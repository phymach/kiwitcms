import { Routes } from '@angular/router'
import { Forbidden } from './errors/forbidden'
import { NotFound } from './errors/not-found'

export const routes: Routes = [
  { path: 'plan', loadChildren: () => import('./plans/plans.routes').then(m => m.routes) },
  { path: 'forbidden', component: Forbidden },
  { path: '**', component: NotFound }
]
