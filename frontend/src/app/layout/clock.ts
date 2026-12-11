/** Shows the time on the server, regardless of the time zone of the browser */
export class ServerClock {
  private readonly offset: number

  constructor(serverTime: string, now = Date.now()) {
    this.offset = new Date(serverTime).getTime() - now
  }

  time(now = Date.now()): string {
    const date = new Date(now + this.offset)
    return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  }
}
