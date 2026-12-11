import { HttpClient, HttpErrorResponse } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { firstValueFrom } from 'rxjs'
import { BootstrapService } from './bootstrap.service'

// see RPC_AUTHENTICATION_ERROR in modernrpc.exceptions
const AUTHENTICATION_ERROR = -32098

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': '\'', '&#39;': '\''
}

/**
 * The opposite of html.escape() from Python. Must be done in a single pass,
 * otherwise &amp;lt; becomes < instead of &lt;
 */
export function unescapeHtml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, entity => ENTITIES[entity])
}

/** Server side all strings are escaped, see KiwiTCMSHandlerMixin.escape() */
export function unescapeDeep(value: unknown): unknown {
  if (typeof value === 'string') {
    return unescapeHtml(value)
  }
  if (Array.isArray(value)) {
    return value.map(unescapeDeep)
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, unescapeDeep(val)]))
  }
  return value
}

export class RpcError extends Error {
  constructor(message: string, readonly code: number) {
    super(message)
  }
}

interface RpcResponse {
  result?: unknown
  error?: { code: number, message: string }
}

@Injectable({ providedIn: 'root' })
export class RpcService {
  private readonly http = inject(HttpClient)
  private readonly bootstrap = inject(BootstrapService)

  /** The .filter() methods accept a dictionary, all others a list of arguments. */
  async call<T = unknown>(method: string, params: unknown): Promise<T> {
    const response = await this.post({
      jsonrpc: '2.0',
      method,
      params: Array.isArray(params) ? params : [params],
      id: 'jsonrpc'
    })

    if (response.error) {
      if (response.error.code === AUTHENTICATION_ERROR) {
        // either the session has expired, in which case this redirects to
        // the login page, or there really is no permission
        await this.bootstrap.load()
      }
      throw new RpcError(response.error.message, response.error.code)
    }
    return unescapeDeep(response.result) as T
  }

  private async post(body: object): Promise<RpcResponse> {
    try {
      return await firstValueFrom(this.http.post<RpcResponse>('/json-rpc/', body))
    } catch (error) {
      // some errors are returned with a status code different than 200
      if (error instanceof HttpErrorResponse && error.error?.error?.message) {
        return error.error
      }
      throw error
    }
  }
}
