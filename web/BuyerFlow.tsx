import { useState, type CSSProperties } from 'react'
import type { Holding } from '../src/shared/check'
import { short } from '../src/shared/types'

export function portion(row: Holding) {
  if (row.state === 'unknown') return 'Unknown'
  if (row.state === 'out') return 'At or below start'
  const percentage = (row.fraction ?? 0) * 100
  if (percentage === 100) return '100% or more'
  if (percentage < 1) return 'Under 1%'
  if (percentage < 50 && percentage > 49) return 'Just under 50%'
  if (percentage > 99) return 'Over 99%'
  return Math.round(percentage) + '% left'
}

const group = (r: Holding) => (r.state === 'half' ? 0 : r.state === 'unknown' ? 2 : 1)
const stroke = (row: Holding) =>
  row.state === 'half' ? 'var(--mint)' : row.state === 'unknown' ? 'var(--sky)' : 'var(--orange)'

function lanes(rows: Holding[]) {
  const sorted = [...rows].sort((a, b) => group(a) - group(b))
  const kept = rows.filter((r) => r.state === 'half').length
  const unknown = rows.filter((r) => r.state === 'unknown').length
  const below = rows.length - kept - unknown
  const gap = 22
  const splits = Number(!!kept) + Number(!!below) + Number(!!unknown) - 1
  const position = (i: number) =>
    rows.length < 2
      ? 100
      : 20 +
        (i * (160 - gap * splits)) / (rows.length - 1) +
        (kept && i >= kept ? gap : 0) +
        (below && i >= kept + below ? gap : 0)
  const label = (a: number, b: number) => (position(a) + position(a + b - 1)) / 4.1 + '%'
  return { kept, below, unknown, label, at: (row: Holding) => position(sorted.indexOf(row)) }
}

function pathBetween(a: number, b: number) {
  return ['M', 9, a, 'C', 184, a, 201, b, 397, b].join(' ')
}

export function buyerPaths(rows: Holding[], prior?: Holding[]) {
  const before = prior && lanes(prior)
  const after = lanes(rows)
  const paths = rows.map((row, i) => {
    const a =
      before && prior ? before.at(prior[i]) : rows.length < 2 ? 100 : 20 + (i * 160) / (rows.length - 1)
    const b = after.at(row)
    const d = pathBetween(a, b)
    return { row, a, b, d, original: prior?.[i] }
  })
  return { ...after, paths }
}

// Each strand keeps the same start position as the time changes. Its destination
// is a category. The curve is a connector, not an interpolated balance history.
export function BuyerFlow({
  rows,
  select,
  active,
  preview,
  changes = [],
  prior,
}: {
  rows: Holding[]
  prior?: Holding[]
  select: (index: number) => void
  active?: number
  preview?: number
  changes?: { buyer: Holding['buyer']; up: boolean }[]
}) {
  const [over, hover] = useState<number>()
  const focus = over ?? preview ?? active
  const { kept, below, unknown, label, paths } = buyerPaths(rows, prior)
  if (!rows.length) return null
  return (
    <div className="buyerGraphic">
      <div className="braid">
        <svg
          viewBox="0 0 408 205"
          preserveAspectRatio="none"
          role="group"
          aria-label="One line per buyer. Select a line for its balance."
          onMouseLeave={() => hover(undefined)}
        >
          {paths.map(({ row, a, b, d, original }, i) => {
            const color = stroke(row)
            const highlighted = focus === i
            const changed = changes.find((x) => x.buyer.account === row.buyer.account)
            return (
              <g
                key={row.buyer.account}
                className="buyerStrand"
                style={
                  changed
                    ? ({
                        '--origin-path': 'path("' + pathBetween(a, a) + '")',
                        '--origin-y': a + 'px',
                      } as CSSProperties)
                    : undefined
                }
                data-crossing={changed ? '' : undefined}
                role="button"
                tabIndex={0}
                aria-label={'Buyer ' + (i + 1) + ' · ' + short(row.buyer.owner) + ' · ' + portion(row)}
                aria-pressed={active === i}
                opacity={
                  focus !== undefined && !highlighted
                    ? 0.22
                    : !highlighted && changes.length && !changed
                      ? 0.5
                      : 1
                }
                onFocus={() => hover(i)}
                onBlur={() => hover(undefined)}
                onMouseEnter={() => hover(i)}
                onClick={() => select(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    select(i)
                  }
                }}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={highlighted || changed ? 2.6 : 1.55}
                  strokeDasharray={row.state === 'unknown' ? '4 5' : undefined}
                  opacity={highlighted || changed ? 1 : row.state === 'half' ? 0.95 : 0.68}
                />
                <path d={d} fill="none" stroke="transparent" strokeWidth="12" />
                <circle
                  cx="9"
                  cy={a}
                  r={highlighted ? 5 : 3.8}
                  fill={original ? stroke(original) : 'var(--soft)'}
                />
                <circle
                  cx="397"
                  cy={b}
                  r={highlighted ? 5 : 3.8}
                  stroke={color}
                  strokeWidth="1.65"
                  fill={row.state === 'half' ? color : 'var(--surface)'}
                />
                <circle
                  cx="397"
                  cy={b}
                  r="7.3"
                  fill="none"
                  stroke={color}
                  opacity={changed ? 1 : 0}
                  pointerEvents="none"
                />
              </g>
            )
          })}
        </svg>
        <div className="braidLabels">
          {!!kept && (
            <span style={{ top: label(0, kept) }} className="mint">
              <b>{kept}</b> half or more
            </span>
          )}
          {!!below && (
            <span style={{ top: label(kept, below) }} className="orange">
              <b>{below}</b> below half
            </span>
          )}
          {!!unknown && (
            <span style={{ top: label(kept + below, unknown) }}>
              <b>{unknown}</b> unknown
            </span>
          )}
        </div>
      </div>
      <div className="flowNote">
        {focus !== undefined && rows[focus] ? (
          <>
            Buyer {focus + 1} · <span>{short(rows[focus].buyer.owner)}</span> ·{' '}
            <strong style={{ color: stroke(rows[focus]) }}>{portion(rows[focus])}</strong>
          </>
        ) : changes.length ? (
          'Rings show who crossed half. Tap a line for details.'
        ) : (
          'One line per buyer. Tap a line to see the balance.'
        )}
      </div>
    </div>
  )
}
