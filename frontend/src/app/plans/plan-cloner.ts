import { CloneRow } from './plans.models'

export interface CloneValues {
  name: string
  product: number
  version: number
  copy_testcases: boolean
  parent?: number
}

export interface CloneCalls {
  clone(id: number, values: CloneValues): Promise<number>
  setParent(id: number, parent: number): Promise<void>
  /** message is null when the previous error is no longer valid */
  failed(id: number, error: unknown | null): void
}

/**
 * Clones a list of plans. Keeps track of what has already been done so that
 * after an error run() can be called again and will do only the rest.
 */
export class PlanCloner {
  /** maps the id of the source to the id of its clone */
  readonly clones = new Map<number, number>()
  private readonly reparented = new Set<number>()

  constructor(
    private readonly isTree: boolean,
    private readonly rows: Pick<CloneRow, 'id' | 'parentId'>[],
    private readonly calls: CloneCalls
  ) {}

  /** @returns the URL of the next page or null if something failed */
  async run(values: (id: number) => CloneValues): Promise<string | null> {
    let ok = true

    for (const { id } of this.rows) {
      if (!this.clones.has(id)) {
        ok = await this.attempt(id, async () => {
          this.clones.set(id, await this.calls.clone(id, values(id)))
        }) && ok
      }
    }

    // the new parents are known only after all plans have been cloned
    if (ok && this.isTree) {
      for (const [index, row] of this.rows.entries()) {
        ok = await this.setParent(row, index === 0) && ok
      }
    }

    return ok ? this.nextUrl() : null
  }

  private async setParent(row: Pick<CloneRow, 'id' | 'parentId'>, isRoot: boolean): Promise<boolean> {
    if (row.parentId === null || this.reparented.has(row.id)) {
      return true
    }
    const clone = this.clones.get(row.id) as number
    // the clone of the root is placed next to the root itself
    const parent = isRoot ? row.parentId : this.clones.get(row.parentId) as number

    return this.attempt(row.id, async () => {
      await this.calls.setParent(clone, parent)
      this.reparented.add(row.id)
    })
  }

  private async attempt(id: number, action: () => Promise<void>): Promise<boolean> {
    this.calls.failed(id, null)
    try {
      await action()
      return true
    } catch (error) {
      this.calls.failed(id, error)
      return false
    }
  }

  private nextUrl(): string {
    return this.isTree || this.rows.length === 1
      ? `/plan/${this.clones.get(this.rows[0].id)}/`
      : '/plan/search/'
  }
}
