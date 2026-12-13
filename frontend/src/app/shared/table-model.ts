/** What is needed to show and export a column of a table */
export interface Column<T> {
  key: string
  label: string
  text: (row: T) => string
  /** sort by this value instead of text */
  sortBy?: (row: T) => number
  link?: (row: T) => string
  strike?: (row: T) => boolean
  /** shows a warning icon with this tooltip */
  warning?: (row: T) => string
}

export interface Node {
  id: number
  parent: number | null
}

export interface Forest<T> {
  roots: T[]
  childrenOf: Map<number, T[]>
}

/** Rows whose parent is also present are shown below it, all others are at the top level */
export function buildForest<T extends Node>(rows: T[]): Forest<T> {
  const ids = new Set(rows.map(row => row.id))
  const forest: Forest<T> = { roots: [], childrenOf: new Map() }

  for (const row of rows) {
    if (row.parent !== null && row.parent !== row.id && ids.has(row.parent)) {
      const children = forest.childrenOf.get(row.parent) ?? []
      children.push(row)
      forest.childrenOf.set(row.parent, children)
    } else {
      forest.roots.push(row)
    }
  }
  return forest
}

export interface VisibleRow<T> {
  row: T
  depth: number
}

/** Depth first order, descends only where isExpanded() allows it */
export function flatten<T extends Node>(
  rows: T[], forest: Forest<T>, isExpanded: (id: number) => boolean, depth = 0
): VisibleRow<T>[] {
  return rows.flatMap(row => [
    { row, depth },
    ...(isExpanded(row.id) ? flatten(forest.childrenOf.get(row.id) ?? [], forest, isExpanded, depth + 1) : [])
  ])
}

export function sortRows<T>(rows: T[], column: Column<T> | undefined, ascending: boolean): T[] {
  if (!column) {
    return rows
  }
  const { sortBy, text } = column
  const direction = ascending ? 1 : -1
  const compare = sortBy
    ? (a: T, b: T) => sortBy(a) - sortBy(b)
    : (a: T, b: T) => text(a).localeCompare(text(b))
  return [...rows].sort((a, b) => compare(a, b) * direction)
}
