import type { Move } from '../src/shared/types'
import { short, duration } from '../src/shared/types'
import { pct, view } from '../src/shared/analysis'
import { pathData } from './Flow'
import { buyerPaths } from './BuyerFlow'
import { summarize, isExample, rate, type Check, type Holding } from '../src/shared/check'
import { clock, date, localLink, money } from './lib'
import { tail } from './tone'
import QRCode from 'qrcode'

const ink = '#151618',
  paper = '#f4f1e9',
  green = '#14643f',
  orange = '#bc4014',
  faint = '#545654'
const mono = '"Geist Mono Variable", monospace'
const face = '"Archivo Variable", "Geist Variable", sans-serif'

// The QR is drawn directly in whole output pixels with a four-module quiet zone.
function stub(c: CanvasRenderingContext2D, url: string) {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
  const step = Math.floor(323 / (qr.size + 8))
  const size = step * (qr.size + 8)
  const left = Math.round(1668 - size / 2),
    top = Math.round(739 - size / 2)
  c.save()
  c.resetTransform()
  c.fillStyle = paper
  c.fillRect(left, top, size, size)
  c.fillStyle = ink
  for (let i = 0; i < qr.size; i++)
    for (let j = 0; j < qr.size; j++)
      if (qr.get(i, j)) c.fillRect(left + (j + 4) * step, top + (i + 4) * step, step, step)
  c.restore()
}

async function printArt() {
  const image = new Image()
  image.src = '/art/print-flight.png'
  try {
    await image.decode()
    return image
  } catch {
    // A missing illustration must never prevent sharing a reading.
    return null
  }
}

export async function card(m: Move | Check, elapsed: number, min: number, url: string): Promise<Blob> {
  const [flight] = await Promise.all([
    printArt(),
    // Keep the system fallbacks usable when a local font request fails.
    Promise.allSettled([
      document.fonts.load('italic 780 39px ' + face),
      document.fonts.load('670 57px ' + face),
      document.fonts.load('500 18px ' + mono),
    ]),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const c = canvas.getContext('2d')!
  c.scale(1.5, 1.5)
  function label(
    text: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    width = 850,
    style: 'display' | 'italic' | 'mono' = 'display',
  ) {
    c.fillStyle = color
    c.font =
      (style === 'mono' ? '500 ' : style === 'italic' ? 'italic 740 ' : '650 ') +
      size +
      'px ' +
      (style === 'mono' ? mono : face)
    c.letterSpacing = style === 'mono' ? '0px' : -size * 0.043 + 'px'
    c.fillText(text, x, y, width)
  }
  function rule(y: number) {
    c.fillStyle = '#b5b6ae'
    c.fillRect(60, y, 860, 1.3)
  }
  function point(x: number, y: number, r: number, color: string) {
    c.fillStyle = color
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
  }
  const quick = 'buyers' in m
  const recorded = quick ? isExample(m.id) : m.recorded
  const at = quick ? m.current.at : m.at
  const time = new Date(at * 1000)
  const source = m.source === 'GeckoTerminal' ? 'GeckoTerminal' : 'CoinGecko API'
  const stubX = 1112
  c.fillStyle = '#0c0d0e'
  c.fillRect(0, 0, 1280, 720)
  c.fillStyle = paper
  c.beginPath()
  c.roundRect(18, 18, 1244, 684, 19)
  c.fill()
  c.strokeStyle = '#8c8c85'
  c.setLineDash([6, 7])
  c.lineWidth = 1.8
  c.beginPath()
  c.moveTo(962, 30)
  c.lineTo(962, 690)
  c.stroke()
  c.setLineDash([])
  for (const y of [18, 702]) point(962, y, 16, '#0c0d0e')

  c.save()
  c.translate(58, 58)
  c.scale(1.17, 1.17)
  c.fillStyle = '#ef501a'
  c.fill(new Path2D(tail))
  c.restore()
  label('Layover', 132, 92, 42, ink, 184, 'italic')
  label(m.pool.symbol + ' / ' + m.pool.quote, 373, 90, 33, ink, 325)
  c.textAlign = 'right'
  label(quick ? 'BUYER CHECK' : 'BUYER REPLAY', 920, 76, 18, ink, 196, 'mono')
  label(recorded ? 'RECORDED EXAMPLE' : 'SOLANA', 920, 100, 16, faint, 196, 'mono')
  c.textAlign = 'left'
  rule(130)
  rule(474)
  rule(606)

  // Keep the same account paths and state colors as the interactive chart.
  c.fillStyle = '#cfcec6'
  for (let i = 0; i < 21; i++)
    for (let j = 0; j < 13; j++) c.fillRect(568 + i * 17.5, 182 + j * 17.5, 1.75, 1.75)
  let values: string[][]
  if (quick) {
    const s = summarize(m)
    const color = (row: Holding) =>
      row.state === 'unknown' ? '#335ba2' : row.state === 'half' ? green : orange
    const period = m.previous ? '  /  VS ' + clock(m.previous.at) + ' UTC' : ''
    label(m.buys.length + ' BUYS' + period, 60, 187, 18, faint, 479, 'mono')
    label(
      s.total ? s.kept + ' of ' + s.total + (s.total === 1 ? ' buyer' : ' buyers') : 'No clear buyers',
      57,
      265,
      63,
      ink,
      478,
    )
    label(s.total ? 'held at least half.' : 'in this sample.', 57, 331, 60, ink, 478, 'italic')
    const note = s.sameCount
      ? 'Same count, different buyers.'
      : s.changes.length
        ? s.changes.length + ' crossed the halfway mark.'
        : 'Each line is one buyer account.'
    const exclusions = [
      s.uncertain ? s.uncertain + ' unverified buys' : '',
      s.unknown ? s.unknown + ' unknown balances' : '',
      s.pass ? s.pass + ' without a signer gain' : '',
    ].filter(Boolean)
    const moves = s.changes.map(
      (x) =>
        money(s.dollars[m.buyers.indexOf(x.buyer)]) +
        (x.up ? ' buyer rose to half+' : ' buyer fell below half'),
    )
    label(note, 60, 395, 25, ink, 473)
    label(
      exclusions.length
        ? exclusions.join('  /  ')
        : moves.length && moves.length <= 2
          ? moves.join('  /  ')
          : 'Starting balances excluded. Transfers count.',
      60,
      437,
      17,
      exclusions.length ? orange : faint,
      850,
      'mono',
    )
    c.save()
    c.translate(561, 169)
    c.scale(0.88, 1.12)
    for (const { row, d, a, b, original } of buyerPaths(
      s.rows,
      s.prior ?? (recorded ? s.rows : undefined),
    ).paths) {
      const moved = s.changes.some((x) => x.buyer === row.buyer)
      c.globalAlpha = s.changes.length && !moved ? 0.5 : 1
      c.strokeStyle = color(row)
      c.lineWidth = moved ? 3.6 : 2
      c.stroke(new Path2D(d))
      point(9, a, 4.9, original ? color(original) : faint)
      point(397, b, 4.9, color(row))
      if (moved) {
        c.beginPath()
        c.arc(397, b, 8.5, 0, Math.PI * 2)
        c.lineWidth = 1.55
        c.stroke()
      }
    }
    c.restore()
    const change = (prev: number | null, after: number | null) =>
      after === null ? '—' : (prev === null ? '' : rate(prev) + ' → ') + rate(after)
    values = [
      ['PRICE SINCE SAMPLE', pct(s.priceChange)],
      ['BUY SIZE LEFT', change(s.priorShare, s.share)],
      ['EXCL. LARGEST', change(s.priorRest, s.rest)],
    ]
  } else {
    const r = view(m, elapsed, min)
    label(duration(elapsed).toUpperCase() + '  /  ' + m.sample + ' BUYS', 60, 187, 18, faint, 465, 'mono')
    label(r.first.length + ' then. ' + r.total + ' now.', 57, 266, 61, ink, 475)
    label(
      r.returned.length ? r.returned.length + ' came back.' : r.kept.length + ' in common.',
      57,
      333,
      62,
      ink,
      477,
      'italic',
    )
    label(
      r.left.length + ' no longer qualify. ' + r.joined.length + ' joined later.',
      60,
      395,
      24,
      ink,
      475,
    )
    label(
      r.incomplete
        ? 'PARTIAL COVERAGE'
        : min
          ? 'MINIMUM $' + min + ' AT THE ALERT PRICE'
          : 'ABOVE THE STARTING BALANCE',
      60,
      437,
      17,
      r.incomplete ? orange : faint,
      485,
      'mono',
    )
    c.save()
    c.translate(560, 173)
    c.scale(0.53, 0.85)
    for (const l of pathData(r)) {
      const color = {
        kept: green,
        joined: orange,
        returned: '#355aa8',
        unknown: '#895398',
        left: '#757979',
      }[l.k]
      c.setLineDash(l.k === 'returned' ? [11, 5] : [])
      c.lineWidth = 3.4
      c.strokeStyle = color
      c.stroke(new Path2D(l.d))
      for (const [x, y] of [
        [l.x1, l.y1],
        [l.x2, l.y2],
      ])
        point(x, y, r.total > 24 ? 5 : 6.2, color)
    }
    c.restore()
    values = [
      ['POOL PRICE', pct(r.priceChange)],
      ['NET TOKENS ADDED', pct(r.all.rate)],
      ['EXCL. LARGEST', pct(r.rest.rate)],
    ]
  }
  for (const [i, [name, v]] of values.entries()) {
    label(name, 60 + i * 294, 517, 17, faint, 268, 'mono')
    label(v, 60 + i * 294, 570, 44, v.startsWith('−') ? orange : v.startsWith('+') ? green : ink, 268)
  }
  label('Mint  ' + short(m.pool.mint, 10) + '   /   ' + m.pool.venue, 60, 646, 18, ink, 850, 'mono')
  label(
    'Powered by ' + source + '  /  Solana RPC    ·    Selected accounts only',
    60,
    676,
    16,
    faint,
    850,
    'mono',
  )

  c.textAlign = 'center'
  label('SOLANA', stubX, 87, 18, ink, 217, 'mono')
  if (flight) c.drawImage(flight, 984, 112, 256, 86)
  label(quick ? 'CHECKED AT' : 'ORIGINAL ALERT', stubX, 249, 16, faint, 230, 'mono')
  label(date(at) + ' ' + time.getUTCFullYear(), stubX, 294, 32, ink, 217)
  label(clock(at) + ' UTC', stubX, 331, 21, ink, 220, 'mono')
  stub(c, url)
  label(localLink(url) ? 'Local preview' : 'Scan for proof', stubX, 637, 25, ink, 227)
  label('ID  ' + m.id.slice(0, 10).toUpperCase(), stubX, 668, 15, faint, 229, 'mono')
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not create the image.'))),
      'image/png',
    ),
  )
}
