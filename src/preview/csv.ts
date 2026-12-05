const MAX_ROWS = 500
const MAX_COLS = 50

export function renderCsvPreview(container: HTMLElement, blob: Blob, filename: string): Promise<() => void> {
  return blob.text().then((text) => {
    container.replaceChildren()

    const delimiter = filename.toLowerCase().endsWith('.tsv') ? '\t' : detectDelimiter(text)
    const rows = parseDelimited(text, delimiter).slice(0, MAX_ROWS)

    if (rows.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'msp-muted'
      empty.textContent = 'CSV file is empty.'
      container.appendChild(empty)
      return () => undefined
    }

    const note = document.createElement('p')
    note.className = 'msp-muted'
    note.textContent = `Showing up to ${MAX_ROWS} rows × ${MAX_COLS} columns.`
    container.appendChild(note)

    const table = document.createElement('table')
    table.className = 'msp-table'
    const tbody = document.createElement('tbody')

    rows.forEach((row, rowIndex) => {
      const tr = document.createElement('tr')
      row.slice(0, MAX_COLS).forEach((cell) => {
        const cellEl = document.createElement(rowIndex === 0 ? 'th' : 'td')
        cellEl.textContent = cell
        tr.appendChild(cellEl)
      })
      tbody.appendChild(tr)
    })

    table.appendChild(tbody)
    container.appendChild(table)
    return () => undefined
  })
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const commas = (firstLine.match(/,/g) ?? []).length
  const semis = (firstLine.match(/;/g) ?? []).length
  const tabs = (firstLine.match(/\t/g) ?? []).length
  if (tabs >= commas && tabs >= semis) return '\t'
  if (semis > commas) return ';'
  return ','
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const next = text[i + 1]

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === delimiter) {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      continue
    }
    if (ch === '\r') {
      continue
    }
    field += ch
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0))
}
