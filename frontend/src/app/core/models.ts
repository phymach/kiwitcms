export interface MenuItem {
  label: string
  url?: string
  children?: MenuItem[]
  separator?: true
}

export interface Message {
  level: string
  html: string
}

export interface Bootstrap {
  user: { id: number, username: string, hasUsablePassword: boolean }
  permissions: string[]
  csrfToken: string
  language: string
  version: string
  defaultPageSize: number
  /** wall clock time of the server, without UTC offset */
  serverTime: string
  timeZone: string
  menu: MenuItem[]
  helpMenu: { label: string, url: string }[]
  urls: Record<'logout' | 'profile' | 'passwordChange' | 'resetEmail' | 'translationMode', string>
  messages: Message[]
}

export interface Option {
  id: number
  name: string
}
