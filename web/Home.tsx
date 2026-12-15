import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Clock3,
  LoaderCircle,
  Pause,
  Play,
  Search,
  X,
} from 'lucide-react'
import type { Move, Pool, Reply, Search as Markets } from '../src/shared/types'
import { POOL_RE, SIG_RE, duration, short } from '../src/shared/types'
import {
  bestPool,
  checkPath,
  holding,
  EXAMPLE_SECOND,
  type Check,
  type Tracked,
} from '../src/shared/check'
import { addresses, identifier } from '../src/shared/lookup'
import { lastStep, pct, view } from '../src/shared/analysis'
import { api, errorText, jump, money, navigate, price, useFeed } from './lib'
import { Attribution, Avatar, Busy, Warning } from './pieces'
import { BuyerFlow } from './BuyerFlow'
import { TrackingList } from './Tracking'

const times = [0, 300, 600, 900, 1800, 3600]
function Example({ m }: { m: Move }) {
  const [time, set] = useState(900)
  const [playing, play] = useState(false)
  const [active, pick] = useState<number>()
  useEffect(() => {
    if (!playing) return
    const next = times[times.indexOf(time) + 1]
    if (!next) {
      play(false)
      return
    }
    const timer = window.setTimeout(() => set(next), 1900)
    return () => window.clearTimeout(timer)
  }, [time, playing])
  const r = view(m, time)
  const rows = r.first.map((a) => {
    const added = m.original
      .filter((b) => b.account === a.account && b.gain)
      .reduce((n, b) => n + BigInt(b.gain!), 0n)
    const step = time ? lastStep(a, r.when) : a.steps.findLast((s) => s.slot <= m.slot)
    return holding(
      { owner: a.owner, account: a.account, before: a.start, added: String(added), decimals: m.decimals },
      r.known(a) && step ? step.post : null,
    )
  })
  const kept = rows.filter((x) => x.state === 'half').length
  return (
    <section className="demoCheck" aria-label="Recorded example">
      <div className="row between demoTop">
        <div className="row">
          <Avatar symbol={m.pool.symbol} small />
          <b>
            {m.pool.symbol}
            <span> / {m.pool.quote}</span>
          </b>
        </div>
        <span className="cap">
          <Clock3 size={13} /> Recorded example
        </span>
      </div>
      <div className="demoAnswer row between">
        <div aria-live="polite">
          <h2>
            <strong>{kept}</strong> of {rows.length}
          </h2>
          <p>{time ? 'still held at least half' : 'held at least half at the start'}</p>
        </div>
        <div className="right">
          <span className="minor">Price · {time ? duration(time) : 'start'}</span>
          <b className={(r.priceChange ?? 0) < 0 ? 'orange' : 'mint'}>{pct(r.priceChange)}</b>
        </div>
      </div>
      <BuyerFlow
        rows={rows}
        active={active}
        select={(i) => {
          play(false)
          pick(active === i ? undefined : i)
        }}
      />
      <div className="sampleTimes" role="group" aria-label="Time since the buys">
        <button
          onClick={() => {
            if (!playing) set(0)
            play(!playing)
          }}
          aria-label={playing ? 'Pause example' : 'Play example'}
        >
          {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
        </button>
        {times.map((t) => (
          <button
            aria-pressed={time === t}
            key={t}
            onClick={() => {
              play(false)
              set(t)
            }}
          >
            {t ? duration(t) : 'Start'}
          </button>
        ))}
      </div>
      <div className="row between demoFoot">
        <span>Same {rows.length} buyers at every step</span>
        <button className="text" onClick={() => navigate(jump(m.id, time))}>
          Full replay <ArrowUpRight size={15} />
        </button>
      </div>
    </section>
  )
}

function Pools({
  pools,
  choose,
  busy,
  results = false,
}: {
  pools: Pool[]
  choose: (x: Pool) => void
  busy: boolean
  results?: boolean
}) {
  return (
    <div className={results ? 'chooseToken' : 'hotPools'}>
      {pools.map((pool) => (
        <button
          key={pool.address}
          onClick={() => choose(pool)}
          disabled={busy}
          aria-label={'Check ' + pool.symbol + ' on ' + pool.venue + ' · ' + short(pool.mint)}
        >
          <Avatar symbol={pool.symbol} />
          <div className="poolLabel">
            <b>{pool.symbol}</b> <span>/ {pool.quote}</span>
            <small>
              {short(pool.mint, 4)} · {pool.venue}
            </small>
          </div>
          <div className="hotPrice">
            {results ? money(pool.liquidity) : price(pool.price)}
            {results ? (
              <small>Liquidity</small>
            ) : (
              <small className={pool.change < 0 ? 'orange' : 'mint'}>
                {pct(pool.change)} <span>24h</span>
              </small>
            )}
          </div>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  )
}

function Lookup({
  open,
  chooseRef,
}: {
  open: (s: string) => void
  chooseRef: React.MutableRefObject<((x: Pool) => void) | null>
}) {
  const [input, set] = useState('')
  const [matches, show] = useState<Markets>()
  const [status, setStatus] = useState('')
  const [delay, slow] = useState(false)
  const [issue, warn] = useState('')
  const request = useRef<AbortController | undefined>(undefined)
  const retry = useRef<Pool | undefined>(undefined)
  const field = useRef<HTMLInputElement>(null)
  const stop = () => {
    request.current?.abort()
    request.current = undefined
    setStatus('')
    slow(false)
  }
  const check = async (pool?: Pool) => {
    stop()
    warn('')
    show(undefined)
    retry.current = pool
    const ctrl = new AbortController()
    request.current = ctrl
    const { signal } = ctrl
    const timer = window.setTimeout(() => {
      if (!signal.aborted) slow(true)
    }, 12000)
    try {
      if (!pool) {
        const term = identifier(input)
        if (!term && addresses(input).length > 1)
          throw new Error('We found multiple addresses. Paste just the token you want to check.')
        if (!term) {
          field.current?.focus()
          throw new Error('Paste a Solana token address or type its symbol, like $BONK.')
        }
        if (POOL_RE.test(term) || SIG_RE.test(term)) set(term)
        if (SIG_RE.test(term)) {
          open(term)
          return
        }
        setStatus('Finding the token on Solana…')
        const result = await api<Markets>(
          'search?q=' + encodeURIComponent(term),
          'GET',
          undefined,
          signal,
        )
        if (signal.aborted) return
        if (!result.pools.length)
          throw new Error('No matching pool found. Check the address or try the token symbol.')
        if (!POOL_RE.test(term)) {
          const mints = [...new Set(result.pools.map((x) => x.mint))]
          show({ ...result, pools: mints.map((mint) => bestPool(result.pools, mint)!) })
          return
        }
        pool = bestPool(result.pools, term)
        if (!pool) throw new Error('No matching pool found for this token. Try a different address.')
      } else set(pool.mint)
      retry.current = pool
      setStatus('Checking ' + pool.symbol + ' buyers on ' + pool.venue + '…')
      const result = await api<Check>('checks', 'POST', { pool: pool.address }, signal)
      if (!signal.aborted) navigate(checkPath(result.id))
    } catch (e) {
      if (!signal.aborted) warn(errorText(e))
    } finally {
      window.clearTimeout(timer)
      if (!signal.aborted) stop()
    }
  }
  useEffect(() => {
    chooseRef.current = (pool) => {
      field.current?.scrollIntoView({ block: 'center' })
      void check(pool)
    }
    return () => {
      chooseRef.current = null
      request.current?.abort()
    }
  }, [chooseRef])
  const clear = () => {
    stop()
    set('')
    warn('')
    show(undefined)
    field.current?.focus()
  }
  return (
    <div className="lookup">
      <form
        className="lookupForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (!status) void check()
        }}
        role="search"
      >
        <Search size={19} />
        <input
          type="text"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          ref={field}
          aria-label="Solana token address or symbol"
          value={input}
          maxLength={4096}
          placeholder="Token address or $symbol"
          onChange={(e) => {
            stop()
            set(e.target.value)
            warn('')
            show(undefined)
          }}
          onPaste={(e) => {
            const term = identifier(e.clipboardData.getData('text'))
            if (term && (POOL_RE.test(term) || SIG_RE.test(term))) {
              e.preventDefault()
              stop()
              set(term)
              warn('')
              show(undefined)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') clear()
          }}
        />
        {input && !status && (
          <button type="button" className="clearQuery" aria-label="Clear search" onClick={clear}>
            <X size={16} />
          </button>
        )}
        <button type="submit" className="btn primary" disabled={!!status}>
          {status ? (
            <LoaderCircle className="spinner" size={18} />
          ) : (
            <>
              Check <ArrowRight size={17} />
            </>
          )}
        </button>
      </form>
      {status ? (
        <div className="lookupStatus">
          <div className="row between">
            <span role="status">{status}</span>
            <button className="text" onClick={stop}>
              Cancel
            </button>
          </div>
          <p>
            {delay
              ? 'Still waiting for Solana. You can cancel and retry.'
              : 'Reading the buys and checking each account’s balance.'}
          </p>
        </div>
      ) : issue ? (
        <Warning message={issue} retry={() => check(retry.current)} />
      ) : matches ? (
        <div className="matchList">
          <div className="row between">
            <b>Choose the right token</b>
            <button className="text" onClick={clear}>
              Clear
            </button>
          </div>
          <p>Symbols repeat. Match the address before you pick.</p>
          <Pools pools={matches.pools} choose={check} busy={false} results />
          <Attribution terminal={matches.source === 'GeckoTerminal'} />
        </div>
      ) : (
        <div className="lookupHelp">
          Watch the same buyers for 24 hours <span>·</span> No wallet needed
        </div>
      )}
    </div>
  )
}

export function Home({
  open,
  tracking,
  refresh,
}: {
  open: (s: string) => void
  tracking: Tracked[]
  refresh: () => void
}) {
  const example = useFeed<Reply>(tracking.length ? null : 'moves/santa')
  const trends = useFeed<Markets>('search?q=', 90000)
  const chooseRef = useRef<((pool: Pool) => void) | null>(null)
  const unique = trends.data?.pools
    .filter((p, i, list) => list.findIndex((x) => x.mint === p.mint) === i)
    .slice(0, 6)
  return (
    <div className="home">
      <div className={'front' + (tracking.length ? ' returning' : '')}>
        <div className="intro">
          <div className="cap">
            <span className="chainBars" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>{' '}
            Solana buyer check
          </div>
          <h1>
            Who’s still <em>holding?</em>
          </h1>
          <p>
            Paste a token address or a message. See how many recent buyers still hold at least half of
            what they bought.
          </p>
          <Lookup open={open} chooseRef={chooseRef} />
        </div>
        {tracking.length ? (
          <TrackingList list={tracking} refresh={refresh} compact />
        ) : example.data ? (
          <Example m={example.data.move} />
        ) : example.error ? (
          <Warning message={example.error} retry={example.refresh} />
        ) : (
          <Busy>Opening a real example…</Busy>
        )}
      </div>
      <section className="popular">
        <div className="row between">
          <div className="row">
            <h2>Trending on Solana</h2>
            <span>Choose a token to check its buyers</span>
          </div>
          {trends.data && <Attribution terminal={trends.data.source === 'GeckoTerminal'} />}
        </div>
        {trends.error && <Warning message={trends.error} retry={trends.refresh} />}
        {unique?.length ? (
          <Pools pools={unique} choose={(pool) => chooseRef.current?.(pool)} busy={false} />
        ) : (
          !trends.error &&
          (unique ? <p>No trending pools available.</p> : <Busy>Finding active pools…</Busy>)
        )}
      </section>
      <button className="watchTeaser" onClick={() => navigate(checkPath(EXAMPLE_SECOND))}>
        <span className="cap">
          <Clock3 size={14} /> Five minutes apart · Recorded
        </span>
        <b>6 of 10 both times. Buy size left jumped from 16% to 66%.</b>
        <span className="text">
          See who changed <ArrowRight size={15} />
        </span>
      </button>
    </div>
  )
}
