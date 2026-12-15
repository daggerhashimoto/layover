import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, ClockFace, Trend, LoaderCircle, Search } from './Icons'
import type { Pool, Tape, Print, Search as Results } from '../src/shared/types'
import { BUY_COUNTS, short } from '../src/shared/types'
import { identifier } from '../src/shared/lookup'
import { pct } from '../src/shared/analysis'
import { api, clock, date, errorText, jump, money, navigate, num, price, useFeed } from './lib'
import { Attribution, Avatar, Busy, ID, Modal, Warning } from './pieces'

type Sheet = Tape & { serverTime: number; canRange: boolean }
type Pick = { address: string; txSig?: string; txTime?: number }
type Props = { close: () => void; query?: string; pool?: string }

export function MarketPicker({ close, query = '', pool }: Props) {
  const [input, change] = useState(query)
  const [term, setTerm] = useState(identifier(query))
  const [pick, select] = useState<Pick | undefined>(pool ? { address: pool } : undefined)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const id = setTimeout(() => setTerm(identifier(input)), 300)
    return () => clearTimeout(id)
  }, [input])
  const search = useFeed<Results>(!pick && term !== null ? 'search?q=' + encodeURIComponent(term) : null)
  const editing = term !== identifier(input)
  const results = search.data
  const choose = (p: Pool) =>
    select({ address: p.address, txSig: results?.txSig, txTime: results?.txTime })
  return (
    <Modal title={pick ? 'Choose a moment' : 'Find a Solana market'} wide close={close}>
      {pick ? (
        <SelectTape
          pick={pick}
          back={() => {
            select(undefined)
            window.setTimeout(() => ref.current?.focus(), 40)
          }}
          close={close}
        />
      ) : (
        <>
          <form
            className="searchField"
            onSubmit={(e) => {
              e.preventDefault()
              if (!editing && results?.pools[0]) choose(results.pools[0])
            }}
          >
            <Search size={20} />
            <input
              placeholder="Symbol, mint, pool, transaction or pasted call"
              autoFocus
              ref={ref}
              value={input}
              aria-label="Market search"
              spellCheck={false}
              onChange={(e) => change(e.target.value)}
              maxLength={6000}
            />
            {!!input && (
              <button
                type="button"
                className="text"
                onClick={() => {
                  change('')
                  ref.current?.focus()
                }}
              >
                Clear
              </button>
            )}
          </form>
          <div className="helper">
            Paste a message with an address. Only the extracted identifier leaves your browser.
          </div>
          {!input && (
            <div className="recordChoices">
              <span className="cap">Recorded moves</span>
              {[
                ['santa', 'santa · A change of hands'],
                ['trump', 'TRUMP · One buyer'],
                ['penguin', 'PENGUIN · 24 hours'],
              ].map(([id, name]) => (
                <button
                  key={id}
                  onClick={() => {
                    navigate(jump(id))
                    close()
                  }}
                >
                  <ClockFace size={15} />
                  {name}
                  <ArrowRight size={13} />
                </button>
              ))}
            </div>
          )}
          <div className="row between marketHeading">
            <h3>
              {term ? (
                'Matching pools'
              ) : (
                <>
                  <Trend size={16} /> Trending on Solana
                </>
              )}
            </h3>
            {results && (
              <span className="cap">
                <Attribution terminal={results.source === 'GeckoTerminal'} />
              </span>
            )}
          </div>
          {term === null ? (
            <Warning message="Paste a Solana mint or symbol, or a transaction link. Private chat links cannot be opened." />
          ) : search.error ? (
            <Warning message={search.error} retry={search.refresh} />
          ) : editing || !results ? (
            <Busy>Finding pools…</Busy>
          ) : !results.pools.length ? (
            <div className="empty">No matching pools. Try the base token’s mint address.</div>
          ) : (
            <div className="markets" role="list">
              {results.pools.map((x) => (
                <div role="listitem" key={x.address}>
                  <button className="poolOption" onClick={() => choose(x)}>
                    <Avatar mint={x.mint} symbol={x.symbol} small />
                    <span>
                      <strong>
                        {x.symbol} <small>/ {x.quote}</small>
                      </strong>
                      <span className="minor">
                        {x.venue} · {short(x.mint, 4)}
                      </span>
                    </span>
                    <span className="poolLiq">
                      {money(x.liquidity)}
                      <span className="minor">Liquidity</span>
                    </span>
                    <span className="right">
                      {price(x.price)}
                      <span className={'minor ' + (x.change >= 0 ? 'mint' : 'orange')}>
                        {pct(x.change)} · 24h
                      </span>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

function SelectTape({ pick, back, close }: { pick: Pick; back: () => void; close: () => void }) {
  const [until, setUntil] = useState(pick.txTime)
  const feed = useFeed<Sheet>('tape/' + pick.address + (until ? '?until=' + until : ''))
  return (
    <>
      <button className="text back" onClick={back}>
        <ArrowLeft size={14} /> All markets
      </button>
      {feed.error ? (
        <>
          <Warning message={feed.error} retry={feed.refresh} />
          {until && (
            <button className="btn" onClick={() => setUntil(undefined)}>
              Use latest trades
            </button>
          )}
        </>
      ) : !feed.data ? (
        <Busy>Reading the pool tape…</Busy>
      ) : (
        <TapePicker
          key={feed.data.fetched + '-' + until}
          sheet={feed.data}
          txSig={until === pick.txTime ? pick.txSig : undefined}
          close={close}
          refresh={feed.refresh}
          until={until}
          setUntil={setUntil}
        />
      )}
    </>
  )
}
type SheetProps = {
  sheet: Sheet
  txSig?: string
  close: () => void
  refresh: () => void
  until?: number
  setUntil: (s?: number) => void
}
function TapePicker({ sheet, txSig, close, refresh, until, setUntil }: SheetProps) {
  const p = sheet.pool
  const settled = sheet.trades.filter((r) => r.time <= sheet.serverTime - 60)
  const match = txSig ? settled.findIndex((r) => r.sig === txSig) : -1
  const requested = until ? settled.findLastIndex((t) => t.time <= until) : settled.length - 1
  const start = txSig ? match : requested
  const [idx, index] = useState(start)
  const [size, count] = useState(
    settled.slice(0, idx + 1).filter((x) => x.side === 'buy').length >= 13 ? 13 : 5,
  )
  const [submitting, submit] = useState(false)
  const [error, setError] = useState('')
  const timeInput = useRef<HTMLInputElement>(null)
  const row = settled[idx]
  const buys = settled.filter((r) => row && r.slot <= row.slot && r.side === 'buy')
  const slice = buys.slice(-size)
  const first = slice[0]
  const draw = async () => {
    if (!row || slice.length < size || submitting) return
    submit(true)
    setError('')
    try {
      const { id } = await api<{ id: string }>('moves', 'POST', {
        pool: p.address,
        sig: row.sig,
        time: row.time,
        size,
      })
      navigate(jump(id))
      close()
    } catch (e) {
      setError(errorText(e))
      submit(false)
    }
  }
  return (
    <>
      <div className="row poolName">
        <Avatar mint={p.mint} symbol={p.symbol} />
        <div>
          <h3>
            {p.symbol} <small>/ {p.quote}</small>
          </h3>
          <div className="minor">
            {p.venue} · <ID value={p.address} />
          </div>
        </div>
        <div className="right push">
          {price(p.price)}
          <div className="minor">Latest quote</div>
        </div>
      </div>
      {settled.length ? (
        <>
          <div className="row between chartHead">
            <span>{row ? date(row.time) + ' · ' + clock(row.time) + ' UTC' : 'No exact match'}</span>
            <span>{row ? price(row.price) : ''}</span>
          </div>
          <Candles trades={settled} selected={idx} onSelect={index} />
          <input
            type="range"
            min="0"
            max={settled.length - 1}
            step="1"
            aria-label="Choose the last transaction"
            value={Math.max(idx, 0)}
            onChange={(e) => index(Number(e.target.value))}
          />
          <div className="row between helper">
            <span>
              {settled.length} settled trades · {clock(settled[0].time, false)}–
              {clock(settled.at(-1)!.time, false)} UTC
            </span>
            <button
              className="text"
              onClick={() => {
                if (until) setUntil()
                else if (idx !== settled.length - 1) index(settled.length - 1)
                else refresh()
              }}
            >
              Latest
            </button>
          </div>
          <div className="quickTimes">
            {[5, 15, 30, 60].map((n) => {
              const i = settled.findLastIndex((t) => t.time <= sheet.serverTime - 60 * n)
              return (
                <button key={n} className="chip" disabled={i < 0} onClick={() => index(i)}>
                  {n}m ago
                </button>
              )
            })}
          </div>
          {row && (
            <div className="row helper sourceCredit">
              Selected trade <ID value={row.sig} type="tx" />{' '}
              <Attribution terminal={sheet.source === 'GeckoTerminal'} />
            </div>
          )}
          {!row && (
            <Warning
              message={
                txSig
                  ? 'This transaction is outside the settled tape or is missing. Choose another moment.'
                  : 'That time is outside the loaded trades. Select an available candle.'
              }
            />
          )}
          <div className="row between batchSize">
            <h3>Original buy group</h3>
            <div className="seg">
              {BUY_COUNTS.map((n) => (
                <button key={n} aria-pressed={size === n} onClick={() => count(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <p className="smallCopy">
            {first && slice.length === size
              ? 'Check the last ' +
                size +
                ' buy transactions from ' +
                clock(first.time) +
                ' to ' +
                clock(row.time) +
                ' UTC. Balances include all activity through the selected Solana slot.'
              : 'This moment has only ' +
                slice.length +
                ' earlier buys. Choose a smaller group or move forward.'}
          </p>
        </>
      ) : (
        <Warning
          message="This feed has no settled trades. Wait a minute or choose a different pool."
          retry={refresh}
        />
      )}
      {sheet.canRange && (
        <details className="range">
          <summary>Load an earlier window</summary>
          <div className="row">
            <input ref={timeInput} type="datetime-local" aria-label="Local date and time" />
            <button
              className="btn"
              onClick={() => {
                const n = Date.parse(timeInput.current?.value ?? '')
                if (n) setUntil(Math.floor(n / 1000))
              }}
            >
              Load
            </button>
          </div>
          <p className="helper">Local time · up to 30 days with CoinGecko range access.</p>
        </details>
      )}
      {error && <Warning message={error} />}
      <button
        className="btn primary full"
        disabled={submitting || !row || slice.length !== size}
        onClick={draw}
      >
        {submitting ? (
          <>
            <LoaderCircle className="spinner" size={18} /> Pinning this moment…
          </>
        ) : (
          <>
            Analyze {size} buys <ArrowRight size={17} />
          </>
        )}
      </button>
      <p className="helper">
        Includes up to {num(32)} subsequent buy transactions in this pool. Subscribe on the receipt to
        keep checking for 24 hours.
      </p>
    </>
  )
}

function Candles({
  trades,
  selected,
  onSelect,
}: {
  trades: Print[]
  selected: number
  onSelect: (v: number) => void
}) {
  const low = trades[0].time,
    hi = trades.at(-1)!.time
  const width = 630,
    bins = Math.min(60, trades.length)
  const step = Math.max(1, Math.ceil((hi - low + 1) / bins))
  const n = Math.ceil((hi - low + 1) / step)
  const high = Math.max(...trades.map((t) => t.price)),
    bottom = Math.min(...trades.map((t) => t.price))
  const y = (p: number) => 141 - ((p - bottom) / (high - bottom || 1)) * 124
  const groups: (Print & { i: number })[][] = Array.from({ length: n }, () => [])
  trades.forEach((r, i) => groups[Math.floor((r.time - low) / step)].push({ ...r, i }))
  const at = groups.findIndex((g) => g.some((x) => x.i === selected))
  const select = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const k = Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.x) * n) / box.width)))
    const row = groups[k].at(-1)
    if (row) onSelect(row.i)
  }
  return (
    <svg
      viewBox="0 0 630 158"
      className="candles"
      role="img"
      aria-label={'Select a ' + step + '-second candle. Use the slider to choose an individual trade.'}
      onPointerDown={select}
      onPointerMove={(e) => {
        if (e.buttons === 1) select(e)
      }}
    >
      {[17, 48, 79, 110, 141].map((j) => (
        <path key={j} d={'M0 ' + j + 'H630'} stroke="var(--line)" strokeDasharray="2 5" />
      ))}
      {groups.map((rows, i) => {
        if (rows.length === 0) return null
        const open = rows[0].price,
          close = rows.at(-1)!.price,
          color = open <= close ? 'var(--mint)' : 'var(--orange)'
        const x = ((i + 0.5) * width) / n,
          w = Math.min(12, (width / n) * 0.68)
        const range = rows.map((t) => t.price)
        return (
          <g key={i} opacity={i > at ? 0.37 : 1}>
            {i === at && <path d={'M' + x + ' 0V158'} stroke="white" strokeDasharray="3 3" />}
            <path
              d={'M' + x + ' ' + y(Math.max(...range)) + 'V' + y(Math.min(...range))}
              stroke={color}
              strokeWidth="1.5"
            />
            <rect
              x={x - w / 2}
              y={Math.min(y(open), y(close))}
              width={w}
              height={Math.max(2, Math.abs(y(open) - y(close)))}
              fill={color}
            />
            <title>
              {clock(rows.at(-1)!.time)} UTC · {price(close)} · {rows.length} trades
            </title>
          </g>
        )
      })}
    </svg>
  )
}
