import { HttpClient } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { firstValueFrom } from 'rxjs'

type Catalog = Record<string, string | string[]>

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly http = inject(HttpClient)
  private catalog: Catalog = {}

  async load(): Promise<void> {
    const response = await firstValueFrom(this.http.get<{ catalog: Catalog }>('/ui-api/i18n/'))
    this.catalog = response.catalog
  }

  t(msgid: string): string {
    const value = this.catalog[msgid]
    return (Array.isArray(value) ? value[0] : value) || msgid
  }
}
