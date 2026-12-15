import { useState } from 'react'
import { ArrowUpRight, MousePointer2 } from 'lucide-react'
import { duration, short } from '../src/shared/types'
import type { Account } from '../src/shared/types'
import type { Reading } from '../src/shared/analysis'
import { compact } from './lib'

type Kind = 'kept' | 'left' | 'joined' | 'unknown' | 'returned'
type Line = { a: Account; k: Kind; d: string; x1: number; y1: number; x2: number; y2: number }
const color: Record<Kind, string> = {
  kept: 'var(--mint)',
  joined: 'var(--orange)',
  left: '#879698',
  unknown: '#c39ce8',
  returned: 'var(--sky)',
}
const position = (i: number, n: number) => (n <= 1 ? 128 : 32 + ((i + 0.5) * 187) / n)
const lower = (i: number, n: number) => (n === 1 ? 0.5 : (i + 0.5) / n)
export function pathData(r: Reading): Line[] {
  const count = r.first.length
  const bySize = (a: Account, b: Account) => r.atStart(b) - r.atStart(a)
  const org = [...r.first].sort(bySize)
  const remaining = org.filter((a) => r.kept.includes(a))
  const arrived = [...r.joined].sort((a, b) => r.now(b) - r.now(a))
  const gone = org.filter((a) => !remaining.includes(a))
  // Direct survivors stay connected from end to end. Exits and arrivals
  // terminate on separate baselines and never imply transfers between people.
  const all: Line[] = []
  for (const [i, a] of org.entries()) {
    const x1 = 15,
      y1 = position(i, count),
      j = remaining.indexOf(a)
    if (j !== -1) {
      const x2 = 665,
        y2 = position(j, r.total)
      all.push({
        a,
        k: r.returned.includes(a) ? 'returned' : 'kept',
        x1,
        y1,
        x2,
        y2,
        d: 'M ' + x1 + ' ' + y1 + ' C 260 ' + y1 + ' 404 ' + y2 + ' ' + x2 + ' ' + y2,
      })
    } else {
      const k = gone.indexOf(a),
        f = lower(k, gone.length)
      const x2 = 302 - 137 * f,
        y2 = 256
      all.push({
        a,
        k: r.known(a) ? 'left' : 'unknown',
        x1,
        y1,
        x2,
        y2,
        d:
          'M ' +
          x1 +
          ' ' +
          y1 +
          ' C ' +
          x2 * 0.93 +
          ' ' +
          y1 +
          ' ' +
          x2 +
          ' ' +
          (y1 + 9) +
          ' ' +
          x2 +
          ' ' +
          y2,
      })
    }
  }
  for (const [i, a] of arrived.entries()) {
    const f = lower(i, arrived.length),
      x1 = 378 + 137 * f,
      y1 = 256
    const x2 = 665,
      y2 = position(i + remaining.length, r.total)
    all.push({
      a,
      k: 'joined',
      x1,
      y1,
      x2,
      y2,
      d:
        'M ' +
        x1 +
        ' ' +
        y1 +
        ' C ' +
        x1 +
        ' ' +
        (y2 + 9) +
        ' ' +
        (680 - (680 - x1) * 0.93) +
        ' ' +
        y2 +
        ' ' +
        x2 +
        ' ' +
        y2,
    })
  }
  return all
}

export function Flow({ reading: r, select }: { reading: Reading; select: (a: Account) => void }) {
  const [over, setOver] = useState('')
  const lines = pathData(r)
  const elapsed = r.point.elapsed
  const current = lines.find((x) => x.a.account === over)
  const width = Math.max(r.first.length, r.total) > 22 ? 1.3 : 2
  const rad = Math.max(r.first.length, r.total) > 22 ? 2.5 : 4.3
  const focus = (x: Line) => () => setOver(x.a.account)
  const off = () => setOver('')
  return (
    <div className="flow">
      <div className="flowtop">
        <div>
          <strong>{r.first.length}</strong>
          <span>At alert</span>
        </div>
        <div className="flightline">
          <span />
          <b>{elapsed ? duration(elapsed) : 'Start'}</b>
          <span />
        </div>
        <div>
          <span>{elapsed ? 'At checkpoint' : 'At start'}</span>
          <strong>{r.total}</strong>
        </div>
      </div>
      <svg
        className="ribbon"
        viewBox="0 0 680 285"
        role="group"
        aria-label="Tracked accounts. Select a path to inspect its transactions."
        onMouseLeave={off}
      >
        <defs>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="10" cy="10" r="0.9" fill="#6a8988" opacity=".32" />
          </pattern>
          <linearGradient id="fade">
            <stop stopColor="#0e1518" stopOpacity="0" />
            <stop offset=".5" stopColor="#0e1518" stopOpacity=".72" />
            <stop offset="1" stopColor="#0e1518" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="12" y="8" width="656" height="255" fill="url(#grid)" />
        {[15, 665].map((x) => (
          <path key={x} d={'M' + x + ' 18 V233'} stroke="var(--line)" strokeDasharray="2 6" />
        ))}
        {!lines.length && (
          <text x="340" y="140" fill="var(--muted)" textAnchor="middle" fontSize="18">
            No accounts meet this threshold
          </text>
        )}
        {lines.map((l, i) => {
          const { a, k, d, x1, y1, x2, y2 } = l,
            hit = current === l
          const active = k === 'kept' || k === 'joined' || k === 'returned'
          return (
            <g
              key={a.account}
              className="strand"
              tabIndex={0}
              role="button"
              aria-label={'Inspect ' + short(a.owner) + ' · ' + k}
              opacity={current && !hit ? 0.16 : 1}
              onMouseEnter={focus(l)}
              onFocus={focus(l)}
              onBlur={off}
              onClick={() => select(a)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  select(a)
                }
              }}
            >
              <path d={d} stroke="transparent" strokeWidth={10} fill="none" pointerEvents="stroke" />
              <path
                className="thread"
                d={d}
                stroke={color[k]}
                strokeWidth={hit ? 4 : width}
                fill="none"
                strokeDasharray={k === 'unknown' ? '4 4' : k === 'returned' ? '11 5' : undefined}
                opacity={hit ? 1 : active ? 0.78 : 0.5}
              />
              <circle cx={x1} cy={y1} r={hit ? 6 : rad} fill={color[k]} />
              <circle
                cx={x2}
                cy={y2}
                r={hit ? 6 : rad}
                stroke={color[k]}
                strokeWidth="1.75"
                fill={active ? color[k] : 'var(--bg)'}
              />
              {active && (
                <circle
                  className="traveller"
                  r={hit ? 4 : 2.65}
                  fill={k === 'kept' ? '#ccffe6' : k === 'returned' ? '#ddecff' : '#ffe5cc'}
                  pointerEvents="none"
                >
                  <animateMotion
                    dur={k === 'kept' ? '7s' : '5s'}
                    begin={'-' + i * 1.47 + 's'}
                    repeatCount="indefinite"
                    path={d}
                  />
                </circle>
              )}
            </g>
          )
        })}
        {!!elapsed && (
          <g fontSize="14" fontFamily="var(--mono)" textAnchor="middle">
            {r.left.length > 0 && (
              <text x="233" y="282" fill="var(--muted)">
                {r.left.length} left
              </text>
            )}
            {r.joined.length > 0 && (
              <text x="448" y="282" fill="var(--orange)">
                {r.joined.length} joined
              </text>
            )}
          </g>
        )}
      </svg>
      <div className="flowCaption">
        {current ? (
          <button onClick={() => select(current.a)} className="row detail">
            <span className="dot" style={{ background: color[current.k] }} />
            <b>{short(current.a.owner)}</b>
            <span>{current.k}</span>
            <span>
              {r.known(current.a) ? compact(r.now(current.a)) + ' tokens vs start' : 'Unverified'}
            </span>
            <ArrowUpRight size={14} />
          </button>
        ) : (
          <>
            <div className="row legend">
              <span>
                <i />
                {r.kept.length - r.returned.length} original
              </span>
              {!!r.returned.length && (
                <span>
                  <i className="backMark" />
                  {r.returned.length} back
                </span>
              )}
              <span>
                <i className="new" />
                {r.joined.length} later
              </span>
              <span>
                <i className="departed" />
                {r.left.length} below threshold
              </span>
              {!!r.goneUnknown.length && <span>{r.goneUnknown.length} unknown</span>}
            </div>
            <span className="flowHint">
              <MousePointer2 size={13} /> Inspect a path
            </span>
          </>
        )}
      </div>
    </div>
  )
}
