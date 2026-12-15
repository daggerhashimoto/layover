import type { Move } from '../src/shared/types'
import { short, duration } from '../src/shared/types'
import { pct, view } from '../src/shared/analysis'
import { pathData } from './Flow'
import { clock, date } from './lib'
import QRCode from 'qrcode'

const ink = '#0d1417',
  paper = '#f4f6ef',
  mint = '#87efc2',
  orange = '#ffb17b',
  faint = '#97aaa9'
const sign =
  'M1 18h10C24 18 21 4 34 4a14 14 0 1 1 0 28C21 32 24 18 11 18M1 28h9c16 0 15-17 24-17a7 7 0 1 1 0 14c-9 0-8-17-24-17H1M48 18h11'
export async function card(m: Move, elapsed: number, min: number, url: string): Promise<Blob> {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const c = canvas.getContext('2d')!
  c.scale(1.5, 1.5)
  const r = view(m, elapsed, min)
  function label(
    text: string,
    x: number,
    y: number,
    size: number,
    fill = paper,
    mono = false,
    width = 1180,
  ) {
    c.fillStyle = fill
    c.font =
      (mono ? '470 ' : '580 ') +
      size +
      'px ' +
      (mono ? '"Geist Mono Variable",monospace' : '"Geist Variable",sans-serif')
    c.letterSpacing = mono ? '0px' : -size * 0.045 + 'px'
    c.fillText(text, x, y, width)
  }
  c.fillStyle = ink
  c.fillRect(0, 0, 1280, 720)
  c.save()
  c.translate(56, 48)
  c.scale(1.15, 1.15)
  c.strokeStyle = mint
  c.lineWidth = 4
  c.stroke(new Path2D(sign))
  c.restore()
  label('Layover', 138, 82, 39)
  label(m.pool.symbol + ' / ' + m.pool.quote, 492, 78, 32, paper, false, 378)
  label(m.pool.venue + '  ·  SOLANA', 918, 76, 20, faint, true, 300)
  c.fillStyle = '#39474c'
  c.fillRect(56, 121, 1168, 1)
  c.fillRect(56, 476, 1168, 1)
  label(
    (m.recorded ? 'REPLAY' : 'RECEIPT') +
      '   /   ' +
      duration(elapsed).toUpperCase() +
      '   /   ' +
      m.sample +
      ' BUYS',
    56,
    181,
    18,
    faint,
    true,
  )
  label(r.first.length + ' then. ' + r.total + ' now.', 54, 266, 69, paper, false, 505)
  label(
    r.returned.length ? r.returned.length + ' came back.' : r.kept.length + ' in common.',
    54,
    341,
    68,
    mint,
    false,
    505,
  )
  label(
    r.left.length + ' no longer qualify. ' + r.joined.length + ' joined later.',
    56,
    400,
    23,
    paper,
    false,
    500,
  )
  label(
    r.incomplete
      ? 'PARTIAL COVERAGE'
      : min
        ? 'MINIMUM $' + min + ' AT THE ALERT PRICE'
        : 'ABOVE THE STARTING BALANCE',
    56,
    437,
    17,
    r.incomplete ? orange : faint,
    true,
  )
  c.save()
  c.translate(605, 167)
  c.scale(0.88, 0.94)
  c.fillStyle = '#304042'
  for (let i = 0; i < 34; i++) for (let j = 0; j < 14; j++) c.fillRect(10 + i * 20, 10 + j * 20, 1.5, 1.5)
  for (const l of pathData(r)) {
    const color =
      l.k === 'kept'
        ? mint
        : l.k === 'joined'
          ? orange
          : l.k === 'returned'
            ? '#8abffe'
            : l.k === 'unknown'
              ? '#c39ce8'
              : '#738688'
    c.setLineDash(l.k === 'returned' ? [11, 5] : [])
    c.lineWidth = 2.1
    c.strokeStyle = color
    c.stroke(new Path2D(l.d))
    for (const [x, y] of [
      [l.x1, l.y1],
      [l.x2, l.y2],
    ]) {
      c.beginPath()
      c.arc(x, y, r.total > 24 ? 3 : 4.5, 0, Math.PI * 2)
      c.fillStyle = color
      c.fill()
    }
  }
  c.restore()
  const values = [
    ['POOL PRICE', pct(r.priceChange)],
    ['NET TOKENS ADDED', pct(r.all.rate)],
    ['EXCL. LARGEST', pct(r.rest.rate)],
  ]
  for (const [i, [name, v]] of values.entries()) {
    label(name, 56 + i * 321, 529, 17, faint, true)
    label(v, 56 + i * 321, 589, 47, v.startsWith('−') ? orange : mint)
  }
  label(
    date(m.at) +
      ' ' +
      new Date(m.at * 1000).getUTCFullYear() +
      '  ·  ' +
      clock(m.at) +
      ' UTC  ·  Mint ' +
      short(m.pool.mint, 8),
    56,
    649,
    17,
    paper,
    true,
  )
  const source = m.source === 'GeckoTerminal' ? 'GeckoTerminal' : 'CoinGecko API'
  label(
    'Powered by ' + source + '  /  Solana RPC   ·   Selected accounts only. Scan for the evidence.',
    56,
    685,
    16,
    faint,
    true,
    935,
  )
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
  const step = Math.floor(208 / (qr.size + 8)),
    w = step * (qr.size + 8),
    x = 1223 - w,
    y = 490 + (220 - w) / 2
  c.fillStyle = paper
  c.fillRect(x, y, w, w)
  c.fillStyle = ink
  for (let i = 0; i < qr.size; i++)
    for (let j = 0; j < qr.size; j++)
      if (qr.get(i, j)) c.fillRect(x + (j + 4) * step, y + (i + 4) * step, step, step)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not create the image.'))),
      'image/png',
    ),
  )
}
