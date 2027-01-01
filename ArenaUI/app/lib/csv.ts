/** GET export/{table}. Rows can have different lengths. */
export interface ExportTable { columns: (string | null)[], rows: (string | null)[][] }

const NUMBER = /^[+-]?\d+(?:[.,]\d+)?$/

/** Pilots can choose their own names, and a spreadsheet would run one that looks like a formula. The ' makes it text. Some countries' Excel splits at semicolons, even inside quotes, so what follows one could be a formula too. */
function cell(value: string | null): string {
  const text = (value ?? '').replace(/[;\t\r\n]+/g, ' ')
  const safe = /^\s*[=+\-@]/.test(text.normalize('NFKC')) && !NUMBER.test(text) ? `'${text}` : text
  return /[",]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** The whole file. The results have an empty row for every channel nobody flew on, which is left out. Without the byte order mark Excel garbles names such as Żbik. */
export function csvOf({ columns, rows }: ExportTable): string {
  return `\uFEFF${[columns, ...rows.filter(row => row.length)].map(row => `${row.map(cell).join(',')}\r\n`).join('')}`
}

/** Nothing but names, or not even those. */
export const isBlank = ({ rows }: ExportTable): boolean => !rows.some(row => row.slice(1).some(Boolean))

/** "Club night - every lap.csv", without what Windows doesn't allow in a name. */
export function fileName(event: string, table: string): string {
  const name = event.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100).trim()
  return `${name || 'Event'} - ${table}.csv`
}
