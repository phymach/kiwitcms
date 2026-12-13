import { inject } from '@angular/core'
import { CanActivateFn, RedirectCommand, Router } from '@angular/router'
import { BootstrapService } from './bootstrap.service'

export function permissionGuard(permission: string): CanActivateFn {
  return () => {
    if (inject(BootstrapService).can(permission)) {
      return true
    }
    return new RedirectCommand(inject(Router).parseUrl('/forbidden'), { skipLocationChange: true })
  }
}
