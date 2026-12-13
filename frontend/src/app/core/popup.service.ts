import { Injectable } from '@angular/core'

interface LegacyWindow {
  addTestCases?: (ids: number[], sender: Window) => void
  dismissAddRelatedObjectPopup?: (win: Window, newId: string, newRepr: string) => void
}

/** Pages which aren't rendered by Angular call these functions via window.opener */
@Injectable({ providedIn: 'root' })
export class PopupService {
  private readonly legacy = window as unknown as LegacyWindow
  private readonly related = new Map<string, (id: number, name: string) => void>()

  searchTestCases(callback: (ids: number[]) => void): void {
    this.legacy.addTestCases = (ids, sender) => {
      sender.close()
      // copied because the array belongs to a window which is being closed
      callback(Array.from(ids ?? [], Number))
    }
    window.open('/cases/search/?allow_select=1&nonav=1', 'popup page', 'width=1024,height=612')?.focus()
  }

  /** @param name unique name of the new window */
  addRelated(name: string, url: string, callback: (id: number, name: string) => void): void {
    this.related.set(name, callback)
    this.legacy.dismissAddRelatedObjectPopup = (win, newId, newRepr) => {
      this.related.get(win.name)?.(Number(newId), String(newRepr))
      win.close()
    }
    window.open(url, name, 'height=500,width=1000,resizable=yes,scrollbars=yes')?.focus()
  }

  /** must be called when leaving the page */
  clear(): void {
    this.related.clear()
    delete this.legacy.addTestCases
    delete this.legacy.dismissAddRelatedObjectPopup
  }
}

export function addProductUrl(): string {
  return '/admin/management/product/add/?_popup=1'
}

export function addVersionUrl(product: number): string {
  return `/admin/management/version/add/?_popup=1&product=${product}`
}

export function addCategoryUrl(product: number): string {
  return `/admin/testcases/category/add/?_popup=1&product=${product}`
}

export function addTemplateUrl(): string {
  return '/admin/testcases/template/add/?_popup=1'
}

/** Gives the selected test cases to the page which opened this window, false when there is none */
export function sendToOpener(ids: number[], win: Window = window): boolean {
  try {
    const opener = win.opener as LegacyWindow & { closed?: boolean } | null
    if (!opener || opener.closed || typeof opener.addTestCases !== 'function') {
      return false
    }
    opener.addTestCases(ids, win)
    return true
  } catch {
    return false
  }
}
