import { HttpClient } from '@angular/common/http'
import { Injectable, computed, inject, signal } from '@angular/core'
import { firstValueFrom } from 'rxjs'
import { Bootstrap, Message } from './models'

@Injectable({ providedIn: 'root' })
export class BootstrapService {
  private readonly http = inject(HttpClient)
  private readonly state = signal<Bootstrap | null>(null)
  private readonly permissions = computed(() => new Set(this.state()?.permissions))

  /** true when the application could not be started */
  readonly failed = signal(false)
  readonly messages = signal<Message[]>([])
  /** fixed until the page is loaded again, used inside popup windows */
  readonly nonav = Boolean(new URLSearchParams(window.location.search).get('nonav'))

  get data(): Bootstrap {
    const data = this.state()
    if (!data) {
      throw new Error('load() was not called')
    }
    return data
  }

  get csrfToken(): string {
    return this.state()?.csrfToken ?? ''
  }

  async load(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Bootstrap>('/ui-api/bootstrap/'))
    this.state.set(data)
    // the server returns every message only once
    this.messages.update(messages => [...messages, ...data.messages])
  }

  can(permission: string): boolean {
    return this.permissions().has(permission)
  }

  dismiss(message: Message): void {
    this.messages.update(messages => messages.filter(m => m !== message))
  }
}
