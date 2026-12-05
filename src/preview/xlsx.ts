import * as XLSX from 'xlsx'

const MAX_ROWS = 200
const MAX_COLS = 50

export async function renderXlsxPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  const buffer = await blob.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array' })
  const sheetName = workbook.SheetNames[0]

  container.replaceChildren()

  if (!sheetName) {
    const empty = document.createElement('p')
    empty.className = 'msp-muted'
    empty.textContent = 'Workbook has no sheets.'
    container.appendChild(empty)
    return () => undefined
  }

  const sheet = workbook.Sheets[sheetName]
  const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  }) as unknown as string[][]

  const limited = rows.slice(0, MAX_ROWS)

  const meta = document.createElement('p')
  meta.className = 'msp-muted'
  meta.textContent = `${filename} · sheet “${sheetName}” · up to ${MAX_ROWS} rows (read-only table).`
  container.appendChild(meta)

  if (limited.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-muted'
    empty.textContent = 'Sheet is empty.'
    container.appendChild(empty)
    return () => undefined
  }

  const table = document.createElement('table')
  table.className = 'msp-table'
  const tbody = document.createElement('tbody')

  limited.forEach((row, rowIndex) => {
    const tr = document.createElement('tr')
    const cells = Array.isArray(row) ? row : [String(row)]
    cells.slice(0, MAX_COLS).forEach((cell) => {
      const cellEl = document.createElement(rowIndex === 0 ? 'th' : 'td')
      cellEl.textContent = cell == null ? '' : String(cell)
      tr.appendChild(cellEl)
    })
    tbody.appendChild(tr)
  })

  table.appendChild(tbody)
  container.appendChild(table)
  return () => undefined
}
