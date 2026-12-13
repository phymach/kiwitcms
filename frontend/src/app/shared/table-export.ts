/** The first row contains the column names */
export type Cells = string[][]

export function toCsv(cells: Cells): string {
  // BOM, otherwise Excel doesn't recognize UTF-8
  return '﻿' + cells.map(row => row.map(cell => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n') + '\r\n'
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function exportCsv(cells: Cells, name: string): void {
  download(new Blob([toCsv(cells)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`)
}

export async function exportExcel(cells: Cells, name: string): Promise<void> {
  // this variant doesn't use blob: workers, which are blocked by CSP
  const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread')
  const rows = cells.map((row, index) => row.map(value => (
    index === 0 ? { value, type: String, fontWeight: 'bold' as const } : { value, type: String }
  )))
  download(await writeExcelFile(rows).toBlob(), `${name}.xlsx`)
}

export async function exportPdf(cells: Cells, name: string): Promise<void> {
  const [pdfMake, fonts] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts')
  ])
  const pdf = interop(pdfMake)
  pdf.addVirtualFileSystem(fonts.default)

  const [header, ...body] = cells
  pdf.createPdf({
    pageSize: 'A3',
    pageOrientation: 'landscape',
    pageMargins: [10, 10, 10, 10],
    content: [
      { text: name, fontSize: 15, margin: [0, 0, 0, 10] },
      {
        layout: 'lightHorizontalLines',
        table: {
          headerRows: 1,
          widths: header.map(() => 'auto'),
          body: [header.map(text => ({ text, bold: true })), ...body.map(row => row.map(text => ({ text })))]
        }
      }
    ]
  }).download(`${name}.pdf`)
}

/** CommonJS modules have their exports inside .default */
function interop<T>(module: T): T {
  return (module as { default?: T }).default ?? module
}

/** Prints everything, not only the current page of the table */
export function printTable(cells: Cells, name: string): void {
  const win = window.open('', '_blank')
  if (!win) {
    return
  }

  const doc = win.document
  doc.title = name
  const style = doc.createElement('style')
  style.textContent = 'body { font-family: sans-serif } table { border-collapse: collapse; width: 100% } ' +
    'th, td { border: 1px solid #999; padding: 4px; text-align: left; font-size: 12px }'
  doc.head.append(style)

  const heading = doc.createElement('h1')
  heading.textContent = name
  const table = doc.createElement('table')
  cells.forEach((row, index) => {
    const tr = doc.createElement('tr')
    for (const text of row) {
      const cell = doc.createElement(index === 0 ? 'th' : 'td')
      cell.textContent = text
      tr.append(cell)
    }
    table.append(tr)
  })
  doc.body.append(heading, table)
  win.focus()
  win.print()
}
