// Three descending contrails and the upturned end of the L.
export const tail = 'M0 31 18 3h8L8 31zm12 0L30 3h8L20 31zm12 0L42 3h8L37 23h17l-5 8z'

// Pixel insignias are visual hints. Only the full mint identifies a token.
const inks = ['#ff9366', '#a7dda2', '#91c8ff', '#f3d16f', '#bcafff', '#81dbce', '#ef9cb5', '#d9dedc']
export function insignia(seed: string) {
  let code = 2166136261
  for (const c of seed) code = Math.imul(code ^ c.codePointAt(0)!, 16777619) >>> 0
  const color = inks[code >>> 29]
  let path = ''
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 4; col++) {
      if (!(code & (1 << (row * 4 + col)))) continue
      path += 'M' + col + ' ' + row + 'h1v1h-1Z'
      if (col < 3) path += 'M' + (6 - col) + ' ' + row + 'h1v1h-1Z'
    }
  }
  return { color, path }
}
