import * as XLSX from 'xlsx'

const MAX_ROWS = 500
const MAX_COLS = 50

export async function renderXlsxPreview(
  container: HTMLElement,
  blob: Blob,
  filename: string,
): Promise<() => void> {
  const buffer = await blob.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array' })
  const sheetNames = workbook.SheetNames

  container.replaceChildren()

  if (sheetNames.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'msp-muted'
    empty.textContent = 'Workbook has no sheets.'
    container.appendChild(empty)
    return () => undefined
  }

  let active = sheetNames[0]!

  const root = document.createElement('div')
  root.className = 'msp-xlsx'

  const meta = document.createElement('p')
  meta.className = 'msp-muted'

  const tabs = document.createElement('div')
  tabs.className = 'msp-sheet-tabs'
  tabs.setAttribute('role', 'tablist')

  const tableHost = document.createElement('div')
  tableHost.className = 'msp-sheet-table-host'

  const paint = () => {
    meta.textContent = `${filename} · sheet “${active}” · up to ${MAX_ROWS} rows (read-only)`
    tabs.replaceChildren()
    for (const name of sheetNames) {
      const tab = document.createElement('button')
      tab.type = 'button'
      tab.className = 'msp-sheet-tab'
      tab.setAttribute('role', 'tab')
      tab.setAttribute('aria-selected', name === active ? 'true' : 'false')
      tab.classList.toggle('is-active', name === active)
      tab.textContent = name
      tab.addEventListener('click', () => {
        active = name
        paint()
      })
      tabs.appendChild(tab)
    }

    tableHost.replaceChildren()
    const sheet = workbook.Sheets[active]
    if (!sheet) {
      const missing = document.createElement('p')
      missing.className = 'msp-muted'
      missing.textContent = 'Sheet not found.'
      tableHost.appendChild(missing)
      return
    }

    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    }) as unknown as string[][]

    const limited = rows.slice(0, MAX_ROWS)
    if (limited.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'msp-muted'
      empty.textContent = 'Sheet is empty.'
      tableHost.appendChild(empty)
      return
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
    tableHost.appendChild(table)
  }

  root.append(meta, tabs, tableHost)
  container.appendChild(root)
  paint()
  return () => undefined
}
