export interface NameList { fresh: string[], here: string[] }

/** Pilot names out of pasted text: one a line, or with commas when it is all on one line. Only the first column of a spreadsheet, without list numbers. */
export function namesFrom(text: string, known: string[]): NameList {
  const lines = text.split(/\r?\n/).filter(line => line.trim())
  const parts = lines.length === 1 ? lines[0]!.split(/[,;\t]/) : lines.map(line => line.trimStart().split('\t')[0]!)
  const taken = new Set(known.map(name => name.toLowerCase()))
  const seen = new Set<string>()
  const list: NameList = { fresh: [], here: [] }
  for (const part of parts) {
    const name = part.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, '').replace(/\s+/g, ' ')
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    list[taken.has(key) ? 'here' : 'fresh'].push(name)
  }
  return list
}
