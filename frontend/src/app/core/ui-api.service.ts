import { HttpClient, HttpParams } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { firstValueFrom } from 'rxjs'

@Injectable({ providedIn: 'root' })
export class UiApiService {
  private readonly http = inject(HttpClient)

  get<T>(path: string, query: Record<string, string | string[]> = {}): Promise<T> {
    const params = new HttpParams({ fromObject: query })
    return firstValueFrom(this.http.get<T>(`/ui-api/${path}`, { params }))
  }

  post<T>(path: string, body: object = {}): Promise<T> {
    return firstValueFrom(this.http.post<T>(`/ui-api/${path}`, body))
  }
}
