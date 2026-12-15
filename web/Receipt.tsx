import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  AlarmClock,
  Bookmark,
  BellPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Share2,
  UsersRound,
} from 'lucide-react'
import type { Account, Move, Watch, Reply } from '../src/shared/types'
import { duration, short } from '../src/shared/types'
import type { Reading } from '../src/shared/analysis'
import { signals, view, pct } from '../src/shared/analysis'
import { clock, compact, date, label, money, navigate, poolLink, price, sol } from './lib'
import { AccountSheet, Evidence } from './Evidence'
import { Flow } from './Flow'
import { Attribution, Avatar, CopyButton, ID, Switch } from './pieces'
import { Share, WatchSheet } from './Watch'
import type { Save } from './Watch'

type Props = { data: Reply; url: URL; watch?: Watch; save: Save; market: (pool?: string) => void }
function primaryFact(m: Move, r: Reading, min: number) {
  const n = r.first.length,
    k = r.kept.length,
    j = r.joined.length
  const at = r.point.elapsed
  const lead = at ? n + ' then. ' + r.total + ' now.' : m.sample + ' buys.'
  const noun = (n: number) => (n === 1 ? 'account' : 'accounts')
  const threshold = min ? 'the $' + min + ' minimum' : 'their starting balances'
  const context = m.original.filter((x) => x.outcome === 'pass').length
  if (!at)
    return {
      lead,
      accent: n + ' buyer ' + noun(n) + '.',
      deck:
        'We found ' +
        n +
        ' token ' +
        noun(n) +
        ' above ' +
        threshold +
        '. ' +
        (context ? context + ' buys ended with no signer gain. ' : '') +
        (m.points.length > 1
          ? 'Press play to see whose balance stayed up.'
          : 'Follow this group for the next check at five minutes.'),
    }
  if (!n)
    return {
      lead,
      accent: j ? 'Later buyers arrived.' : 'No group to compare.',
      deck:
        j +
        ' later ' +
        noun(j) +
        (j === 1 ? ' is' : ' are') +
        ' now above ' +
        threshold +
        '. ' +
        (min
          ? 'Turn off the minimum to see all positive changes.'
          : 'No original buyer had a balance increase at the start.'),
    }
  const out = r.left.length
  const accent = r.missing
    ? 'Some data is missing.'
    : k === n
      ? n === 1
        ? 'The same buyer stayed.'
        : 'All ' + n + ' stayed.'
      : k === 0
        ? 'None in common.'
        : (2 * k < n ? 'Only ' : '') + k + ' in common.'
  const initial = !out
    ? 'Every original balance is still above ' + (min ? 'the minimum. ' : 'its starting point. ')
    : min
      ? out + ' of the original ' + n + ' fell below $' + min + '. '
      : r.left.every((a) => r.now(a) === 0)
        ? out + ' of the original ' + n + ' returned to their starting balances. '
        : out + ' of the original ' + n + ' fell back to or below their starting balances. '
  const later = j
    ? j +
      ' later ' +
      noun(j) +
      (j === 1 ? ' is' : ' are') +
      ' above ' +
      (j === 1 && !min ? 'its starting balance' : threshold) +
      '.'
    : 'No later buyers are above ' + threshold + '.'
  const back = r.returned.length
  if (back && !r.missing)
    return {
      lead,
      accent: back === 1 ? 'One came back.' : back + ' came back.',
      deck:
        k +
        ' of ' +
        n +
        ' original accounts are now above ' +
        threshold +
        '. ' +
        back +
        (back === 1 ? ' had dropped out at an earlier check. ' : ' had dropped out at earlier checks. ') +
        later,
    }
  const text = r.missing
    ? 'We cannot verify ' +
      r.missing +
      ' ' +
      noun(r.missing) +
      '. Unverified balances are left out of this comparison.'
    : initial + later
  return { lead, accent, deck: text }
}
function Stress({
  m,
  r,
  min,
  explain,
  select,
}: {
  m: Move
  r: Reading
  min: number
  explain: () => void
  select: (a: Account) => void
}) {
  const [omit, exclude] = useState(false)
  const single = r.first.length < 2
  const shown = omit && !single ? r.rest : r.all
  const route = m.original.find((x) => x.outcome === 'route' && x.account === r.top?.account)
  const low = Math.min(0, shown.end),
    hi = Math.max(shown.start, shown.end)
  const meter = (v: number, name: string, ref = false) => (
    <div className="meter">
      <span>{name}</span>
      <div>
        <i
          style={{
            left: ((Math.min(0, v) - low) / (hi - low || 1)) * 100 + '%',
            width: (Math.abs(v) / (hi - low || 1)) * 100 + '%',
            background: ref ? 'var(--soft)' : shown.end < shown.start ? 'var(--orange)' : 'var(--mint)',
          }}
        />
      </div>
      <span>{compact(v)}</span>
    </div>
  )
  const then = shown.rate === null ? '—' : pct(shown.rate)
  const other = view(m, r.point.elapsed, min ? 0 : 5)
  const slope = r.rest.rate
  const flip = r.all.rate !== null && slope !== null && r.all.rate >= 0 && slope < 0
  const balance = r.top?.steps.findLast((s) => (r.point.elapsed ? s.time <= r.when : s.slot <= m.slot))
  const empty = r.all.valid && balance?.post === '0'
  return (
    <section className="assessment">
      <div className="row between">
        <span className="cap">Original group · net tokens added</span>
        <button className="text tiny" onClick={explain}>
          <Info size={15} /> Method
        </button>
      </div>
      <div className="calcLayout">
        <div>
          <h2>
            {empty
              ? 'The largest buyer’s account is empty.'
              : single
                ? 'What changed in the original group?'
                : flip
                  ? 'One buyer flips the story.'
                  : 'How much depends on one buyer?'}
          </h2>
          <p>
            {!r.first.length ? (
              'No original accounts clear the current threshold.'
            ) : !r.all.valid ? (
              'A balance is unknown. The group calculation is paused.'
            ) : single ? (
              'There’s just one buyer account. We compare its balance with what it held before the first sampled buy.'
            ) : empty ? (
              <>
                The account held {compact(Number(r.top.start) / 10 ** m.decimals)} tokens before the
                sampled buy. A zero balance can reflect a transfer or swap.
              </>
            ) : (
              <>
                The largest buyer{' '}
                {r.share === null ? (
                  'is'
                ) : (
                  <>
                    accounts for <strong>{r.share.toFixed(1)}%</strong> of positive additions
                    {min ? ' in the filtered group' : ''}.
                  </>
                )}{' '}
                {r.share === null && <ID value={r.top.owner} />}{' '}
                {route && (
                  <>
                    Its{' '}
                    <a href={sol(route.sig)} rel="noreferrer" target="_blank">
                      {money(route.usd)} swap
                    </a>{' '}
                    went through a router.
                  </>
                )}
              </>
            )}
          </p>
          {r.top && (
            <button className="text largestLink" onClick={() => select(r.top)}>
              Inspect largest buyer <ArrowRight size={13} />
            </button>
          )}
          {shown.rate !== null && shown.rate < -100 && (
            <p className="helper">
              Below −100% means the group now holds fewer tokens than before these buys.
            </p>
          )}
          {!single && (
            <Switch on={omit} toggle={() => exclude(!omit)}>
              Exclude largest buyer
            </Switch>
          )}
        </div>
        <div className="calculation" aria-live="polite">
          <div className="row between">
            <strong className={'figure ' + ((shown.rate ?? 0) < 0 ? 'orange' : 'mint')}>{then}</strong>
            <span className="minor">
              {shown.size} {shown.size === 1 ? 'account' : 'accounts'}
            </span>
          </div>
          {shown.valid && (
            <>
              {meter(shown.start, 'Alert', true)}
              {meter(shown.end, r.point.elapsed ? duration(r.point.elapsed) : 'Now')}
            </>
          )}
          {omit && !single && other.rest.rate !== null && (
            <span className="minor">
              {pct(other.rest.rate)} {min ? 'with all original accounts' : 'with the $5 minimum'}, largest
              buyer excluded.
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
function Insight({
  m,
  r,
  min,
  active,
  follow,
}: {
  m: Move
  r: Reading
  min: number
  active?: Watch
  follow: () => void
}) {
  const rule = active?.mode ?? 'change'
  const events = signals(m, { mode: rule, min: active?.min ?? min }).filter(
    (x) => x.elapsed <= r.point.elapsed,
  )
  const last = events.at(-1)
  const cap =
    m.recorded || m.points.at(-1)?.elapsed === 86400
      ? 'Rule preview'
      : active
        ? 'Following'
        : 'Watch preview'
  const concentrated = r.first.length <= 1
  return (
    <section className="insight">
      <div className="row between">
        <span className="cap">
          <Radio size={15} />
          {cap}
        </span>
        {last && <span className="mono">{duration(last.elapsed)}</span>}
      </div>
      <h3>
        {r.incomplete
          ? 'Waiting for better coverage'
          : (last?.title ?? (concentrated ? 'Small original group' : 'Watching for a lasting change'))}
      </h3>
      <p>
        {r.incomplete
          ? 'This interval has gaps. Layover pauses signals until two checks have enough evidence.'
          : last
            ? last.text
            : concentrated
              ? 'Departure alerts need at least five original accounts. We can still flag new buyers.'
              : 'We check whether original buyers leave, new buyers stay, or one large buyer masks a drop in the rest of the group.'}
      </p>
      {active && !m.recorded && active.min !== min && (
        <p className="helper">
          Your saved rule uses {active.min ? 'a $5 minimum' : 'all positive increases'}.
        </p>
      )}
      <button className="text" onClick={follow}>
        {active
          ? 'Manage'
          : m.recorded
            ? 'Save replay'
            : m.points.at(-1)?.elapsed === 86400
              ? 'Save receipt'
              : 'Choose alerts'}{' '}
        <ArrowRight size={15} />
      </button>
    </section>
  )
}

export function Receipt({ data: { move: m, next, delayed }, url, watch, save, market }: Props) {
  const requested = url.searchParams.get('t')
  const [focus, inspect] = useState<string>()
  const [open, modal] = useState<'share' | 'watch' | 'examples'>()
  useEffect(() => {
    if (open !== 'examples') return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') modal(undefined)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])
  const [playing, play] = useState(false)
  const [tab, setTab] = useState('Accounts')
  const rail = useRef<HTMLDivElement>(null)
  const explain = () => {
    setTab('Method')
    document.getElementById('evidence')?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  const end = m.points.at(-1)!.elapsed
  const elapsed =
    requested !== null && m.points.some((p) => p.elapsed === Number(requested))
      ? Number(requested)
      : m.id === 'santa'
        ? 900
        : end
  const min = url.searchParams.has('min')
    ? Number(url.searchParams.get('min')) === 5
      ? 5
      : 0
    : (watch?.min ?? 0)
  useEffect(() => {
    const node = rail.current
    const selected = node?.querySelector<HTMLElement>('button[aria-pressed=true]')
    if (!node || !selected) return
    const reveal = () => {
      if (node.scrollWidth <= node.clientWidth) return
      const center =
        selected.getBoundingClientRect().x - node.getBoundingClientRect().x + selected.clientWidth / 2
      node.scrollLeft += center - node.clientWidth / 2
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    return () => observer.disconnect()
  }, [elapsed, end])
  const choose = (t: number, floor = min) => {
    const query = new URLSearchParams({ t: String(t), min: String(floor) })
    navigate(url.pathname + '?' + query, true)
  }
  useEffect(() => {
    if (!playing) return
    const next = m.points.find((p) => p.elapsed > elapsed)
    if (!next) {
      play(false)
      return
    }
    const timer = setTimeout(() => choose(next.elapsed), 1800)
    return () => clearTimeout(timer)
  }, [playing, elapsed, m.id, min])
  const r = view(m, elapsed, min)
  const { lead, accent, deck } = primaryFact(m, r, min)
  const total = m.original.reduce((n, a) => n + a.usd, 0)
  const live = !m.recorded && end < 86400
  const account = r.accounts.find((a) => a.account === focus)
  const select = (a: Account) => {
    play(false)
    inspect(a.account)
  }
  const follow = () => {
    play(false)
    modal('watch')
  }
  const caption = watch
    ? live
      ? 'Following'
      : 'Saved'
    : live
      ? 'Follow this move'
      : m.recorded
        ? 'Save replay'
        : 'Save receipt'
  const toggle = () => {
    if (!playing && elapsed === end) choose(0)
    play(!playing)
  }
  const originalSize = m.sample + (m.consecutive ? ' straight' : '') + ' buys'
  return (
    <div className="receipt">
      <div className="row between marketbar">
        <div className="row pairHead">
          <Avatar symbol={m.pool.symbol} />
          <div className="asset">
            <div className="row assetLine">
              <h2>
                {m.pool.symbol} <small>/ {m.pool.quote}</small>
              </h2>
              <a href={poolLink(m.pool.address)} className="venue" target="_blank" rel="noreferrer">
                {m.pool.venue}
                <ArrowUpRight size={13} />
              </a>
            </div>
            <div className="row assetMeta">
              <a href={sol(m.pool.mint, 'token')} target="_blank" rel="noreferrer" title={m.pool.mint}>
                {short(m.pool.mint)}
              </a>
              <CopyButton text={m.pool.mint} label="Copy token mint" iconOnly />
              <span className="vsep" />
              <time dateTime={new Date(m.at * 1000).toISOString()}>
                {date(m.at)} · {clock(m.at)} UTC
              </time>
            </div>
          </div>
          <div className="recording">
            <button className="badge" onClick={() => modal('examples')}>
              <span className={m.recorded ? 'sampleDot' : 'liveDot'} />
              {m.recorded ? 'Replay' : end === 86400 ? 'Complete' : 'On-chain'}
              <ChevronDown size={13} />
            </button>
          </div>
        </div>
        <div className="row tools">
          <button
            className="btn subtle"
            onClick={() => {
              play(false)
              modal('share')
            }}
          >
            <Share2 size={16} /> Share
          </button>
          <button className={'btn ' + (live && !watch ? 'primary' : 'subtle')} onClick={follow}>
            {watch ? <Check size={16} /> : live ? <BellPlus size={16} /> : <Bookmark size={16} />}
            {caption}
          </button>
          {!live && (
            <button className="btn primary" onClick={() => market(m.pool.address)}>
              <Radio size={16} /> Track live
            </button>
          )}
        </div>
      </div>
      {delayed && (
        <div className="notice">The next check is delayed. Showing the last verified checkpoint.</div>
      )}
      {r.incomplete && (
        <div className="notice">
          Partial coverage · {r.unverified} unresolved buys · {r.missing} missing balances.{' '}
          {r.point.gap ? 'The pool feed skipped part of this interval. ' : ''}Signals are paused at this
          point.
        </div>
      )}
      <div className="hero">
        <div className="headline">
          <div className="cap">
            <span className="spark" /> {originalSize} <span>·</span> {money(total)} <span>·</span>{' '}
            {label(m.at - m.original[0].time)}
          </div>
          <h1 aria-live="polite">
            {lead}
            <br />
            <em>{accent}</em>
          </h1>
          <p>{deck}</p>
          <div className="replayRule">
            {min
              ? 'This replay counts increases worth at least $5 at the starting price.'
              : 'This replay counts any increase above the starting balance.'}
          </div>
          <div className="facts">
            <div>
              <div className="minor">Pool price</div>
              <b className={(r.priceChange ?? 0) >= 0 ? 'mint' : 'orange'}>
                {elapsed ? pct(r.priceChange) : price(m.price)}
              </b>
            </div>
            <div>
              <div className="minor">Originals above start</div>
              <b>
                {r.kept.length} <span>/ {r.first.length}</span>
              </b>
            </div>
            <div>
              <div className="minor">Later arrivals</div>
              <b className={r.joined.length ? 'orange' : ''}>{r.joined.length}</b>
            </div>
          </div>
        </div>
        <Flow reading={r} select={select} />
      </div>
      <div className="timeline">
        {end ? (
          <>
            <button
              className="player"
              aria-label={playing ? 'Pause replay' : elapsed === end ? 'Restart replay' : 'Play replay'}
              onClick={toggle}
            >
              {playing ? (
                <Pause size={15} fill="currentColor" />
              ) : elapsed === end ? (
                <RotateCcw size={16} />
              ) : (
                <Play size={15} fill="currentColor" />
              )}
            </button>
            <div ref={rail} className="rail">
              {m.points.map((p) => (
                <button
                  key={p.elapsed}
                  aria-pressed={elapsed === p.elapsed}
                  className={elapsed > p.elapsed ? 'past' : ''}
                  onClick={() => {
                    play(false)
                    choose(p.elapsed)
                  }}
                >
                  {duration(p.elapsed)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <span className="row firstPoint">
            <AlarmClock size={17} />
            {next ? 'Next check around ' + clock(next, false) + ' UTC' : 'Follow for the next checkpoint'}
          </span>
        )}
        <div className="minimum">
          <Switch on={!!min} toggle={() => choose(elapsed, min ? 0 : 5)}>
            $5 minimum
          </Switch>
        </div>
      </div>
      <div className="row between underRail">
        <span>
          {m.recorded ? 'Recorded · ' : ''}
          {clock(r.when)} UTC ·{' '}
          {min ? 'Values fixed at the alert price' : 'Accounts above their starting balances'}
        </span>
        <span>
          {m.saturated && r.after.length === m.later.length ? 'Capped at the first ' : ''}
          {r.after.length} later buys checked · <Attribution terminal={m.source === 'GeckoTerminal'} />
        </span>
      </div>
      <div className="lower">
        <Stress m={m} r={r} min={min} explain={explain} select={select} />
        <Insight m={m} r={r} min={min} active={watch} follow={follow} />
      </div>
      <Evidence move={m} r={r} select={select} tab={tab} set={setTab} />
      <div className="moreMove">
        <UsersRound />
        <div>
          <h3>What happened to a move you saw?</h3>
          <p>Choose any Solana pool with enough recent trades to follow its buyers.</p>
        </div>
        <button className="btn" onClick={() => market()}>
          Explore markets <ArrowRight size={16} />
        </button>
      </div>
      {account && <AccountSheet a={account} m={m} r={r} close={() => inspect(undefined)} />}
      {open === 'share' && <Share m={m} elapsed={elapsed} min={min} close={() => modal(undefined)} />}
      {open === 'watch' && (
        <WatchSheet m={m} min={min} save={save} active={watch} close={() => modal(undefined)} />
      )}
      {open === 'examples' && (
        <div className="examples">
          <button className="dismiss" aria-label="Dismiss examples" onClick={() => modal(undefined)} />
          <div className="exampleBox">
            <div className="cap">Recorded investigations</div>
            <button
              onClick={() => {
                navigate('/r/santa')
                modal(undefined)
              }}
            >
              <Avatar symbol="santa" small />
              santa · 13 then, 13 now
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => {
                navigate('/r/trump')
                modal(undefined)
              }}
            >
              <Avatar symbol="TRUMP" small />
              TRUMP · 13 buys, one account
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => {
                navigate('/r/penguin?t=7200&min=0')
                modal(undefined)
              }}
            >
              <Avatar symbol="PENGUIN" small />
              PENGUIN · A 24-hour replay
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => {
                modal(undefined)
                market()
              }}
            >
              <Radio size={17} /> Explore live markets
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
