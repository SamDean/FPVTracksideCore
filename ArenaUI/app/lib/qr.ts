// A QR code for a short web address: bytes, medium error correction, versions 1 to 5, always mask 0.
// Any mask is valid. Choosing the best one only matters for unusual contents.

/** Data bytes in a block, blocks, and error correction bytes for each block. */
const VERSIONS = [[16, 1, 10], [28, 1, 16], [44, 1, 26], [32, 2, 18], [43, 2, 24]] as const
/** Medium error correction with mask 0, with its own check bits, as the standard gives them. */
const FORMAT = 0b101010000010010

const EXP = new Uint8Array(510)
const LOG = new Uint8Array(256)
for (let i = 0, value = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = value
  LOG[value] = i
  value = value << 1 ^ (value > 127 ? 0x11D : 0)
}
const times = (a: number, b: number): number => a && b ? EXP[LOG[a]! + LOG[b]!]! : 0

/** Reed-Solomon check bytes for one block. */
function checks(data: number[], count: number): number[] {
  let divisor = [1]
  for (let i = 0; i < count; i++) divisor = [...divisor, 0].map((value, j) => value ^ times(divisor[j - 1] ?? 0, EXP[i]!))
  const rest = [...data, ...Array<number>(count).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const factor = rest[i]!
    divisor.forEach((value, j) => rest[i + j]! ^= times(value, factor))
  }
  return rest.slice(data.length)
}

/** Rows of dark (true) and light squares, without the quiet border. Null when the text is too long. */
export function qrCode(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)]
  const version = VERSIONS.findIndex(([size, blocks]) => bytes.length + 2 <= size * blocks) + 1
  if (!version) return null
  const [size, blocks, extra] = VERSIONS[version - 1]!

  let bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map(byte => byte.toString(2).padStart(8, '0')).join('')}0000`
  const data = bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2))
  for (let pad = 0xEC; data.length < size * blocks; pad ^= 0xEC ^ 0x11) data.push(pad)
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * size, (i + 1) * size))
  const ends = parts.map(part => checks(part, extra))
  const woven = (from: number[][]): number[] => from[0]!.flatMap((_, i) => from.map(part => part[i]!))
  bits = [...woven(parts), ...woven(ends)].map(byte => byte.toString(2).padStart(8, '0')).join('')

  const width = 17 + version * 4
  const grid = Array.from({ length: width }, () => Array<boolean | null>(width).fill(null))
  const set = (row: number, column: number, dark: boolean): void => {
    if (row >= 0 && column >= 0 && row < width && column < width) grid[row]![column] = dark
  }
  const square = (row: number, column: number, reach: number): void => {
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        const ring = Math.max(Math.abs(x), Math.abs(y))
        set(row + y, column + x, reach === 4 ? ring !== 2 && ring !== 4 : ring !== 1)
      }
    }
  }
  for (let i = 8; i < width - 8; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  square(3, 3, 4)
  square(3, width - 4, 4)
  square(width - 4, 3, 4)
  if (version > 1) square(width - 7, width - 7, 2)
  for (let i = 0; i < 15; i++) {
    const dark = !!(FORMAT >> i & 1)
    set(i < 6 ? i : i < 8 ? i + 1 : width - 15 + i, 8, dark)
    set(8, i < 8 ? width - 1 - i : i < 9 ? 7 : 14 - i, dark)
  }
  set(width - 8, 8, true)

  let next = 0
  let up = false
  for (let right = width - 1; right > 0; right -= right === 8 ? 3 : 2) {
    up = !up
    for (let step = 0; step < width; step++) {
      const row = up ? width - 1 - step : step
      for (const column of [right, right - 1]) {
        if (grid[row]![column] === null) grid[row]![column] = (bits[next++] === '1') !== ((row + column) % 2 === 0)
      }
    }
  }
  return grid.map(row => row.map(Boolean))
}
