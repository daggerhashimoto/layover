import { useEffect, useMemo, useState } from 'react'
import { recordedCheck } from '../src/shared/recordedCheck'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Branch,
  Check as Done,
  RefreshCw,
  ShareArrow,
  ClockFace,
} from './Icons'
import {
  changesText,
  checkPath,
  EXAMPLE_FIRST,
  EXAMPLE_SECOND,
  EXAMPLE_CONFIRMED,
  rate,
  summarize,
  type Check,
  type Tracked,
} from '../src/shared/check'
import { pct } from '../src/shared/analysis'
import { api, errorText, money, navigate, useFeed } from './lib'
import { Avatar, Busy, CopyButton, ID, Warning } from './pieces'
import { BuyerFlow } from './BuyerFlow'
import { BuyerDetails, when } from './BuyerDetails'
import { Share } from './Watch'
import { checkAgain, History, nextUpdate, SourceLabel } from './Tracking'

type Props = { id: string; tracking?: Tracked[]; refresh: () => void; market: (address: string) => void }

function windowAge(check: Check) {
  const { buys, current } = check
  const age = (time: number) => Math.max(0, Math.round((current.at - time) / 60))
  const from = age(buys[0].time),
    to = age(buys.at(-1)!.time)
  if (from < 1) return 'under a minute before this check'
  if (to >= 120) {
    const hours = (n: number) => Math.round(n / 6) / 10
    return (
      (hours(to) === hours(from) ? 'about ' + hours(from) : hours(to) + '–' + hours(from)) +
      ' hours before this check'
    )
  }
  return (
    (from === to ? 'about ' + from : to + '–' + from) +
    (from === 1 ? ' minute' : ' minutes') +
    ' before this check'
  )
}

export function CheckView({ id, tracking, refresh, market }: Props) {
  const recording = useMemo(() => recordedCheck(id), [id])
  const example = !!recording
  const feed = useFeed<Check>(example ? null : 'checks/' + id)
  const [busy, start] = useState('')
  const [issue, warn] = useState('')
  const [active, pick] = useState<number>()
  const [exclude, omit] = useState(false)
  const [sharing, shareOpen] = useState(false)
  const [preview, trace] = useState<number>()
  const item = recording ?? feed.data
  useEffect(() => {
    trace(undefined)
    pick(undefined)
    warn('')
    shareOpen(false)
  }, [id])
  useEffect(() => {
    document.title = (item ? item.pool.symbol + ' · Buyer check' : 'Buyer check') + ' · Layover'
  }, [item])
  const home = (
    <button className="text" onClick={() => navigate('/')}>
      <ArrowLeft size={15} />
      Check another token
    </button>
  )
  if (!item)
    return feed.error ? (
      <div className="blank">
        {home}
        <Warning message={feed.error} retry={feed.refresh} />
      </div>
    ) : (
      <Busy>Opening the buyer check…</Busy>
    )
  const { pool, buys, current, previous } = item
  const stats = summarize(item)
  const {
    kept,
    total,
    unknown,
    rows,
    changes,
    comparable,
    pass,
    uncertain,
    priceChange,
    share,
    rest,
    largest,
  } = stats
  const watch = tracking?.find((w) => w.group === item.group)
  const older = watch && watch.at > current.at
  const previousSize = exclude ? stats.priorRest : stats.priorShare
  const size = exclude ? rest : share
  const act = async (action: 'save' | 'again') => {
    start(action)
    warn('')
    try {
      if (action === 'again') await checkAgain(id, refresh)
      else {
        await api('checks/' + id + '/watch', 'PUT')
        refresh()
      }
    } catch (e) {
      warn(errorText(e))
    } finally {
      start('')
    }
  }
  const inspect = (i: number) => {
    pick(i)
    requestAnimationFrame(() => {
      const target = document.getElementById('buyer-' + i)
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'center' })
    })
  }
  const chart = total > 0 && (
    <div className="checkChart">
      <div className="row between checkStamp">
        <span className="cap">
          <Branch size={18} /> Balance check
        </span>
        <span>{when(current.at)}</span>
      </div>
      <BuyerFlow
        rows={rows}
        select={inspect}
        active={active}
        preview={preview}
        changes={changes}
        prior={stats.prior ?? (example ? rows : undefined)}
      />
      <div className="checkNumbers">
        <div>
          <span>Price change</span>
          <b className={priceChange === null ? 'muted' : priceChange < 0 ? 'orange' : 'mint'}>
            {pct(priceChange)}
          </b>
          <small>{priceChange === null ? 'No later trade' : 'Since the last sampled buy'}</small>
        </div>
        <div className="sizeResult">
          <span>Buy size left</span>
          <b>
            {previousSize !== null && size !== null && <span>{rate(previousSize)} → </span>}
            {size === null ? 'Unknown' : rate(size)}
          </b>
          <small>{exclude ? 'Without the largest buyer' : 'Capped at each buyer’s total'}</small>
        </div>
      </div>
      {rest !== null && share !== null && (
        <div className="largestRead">
          <button role="switch" aria-checked={exclude} className="switch" onClick={() => omit(!exclude)}>
            <span className="knob" />
            Exclude largest buyer
          </button>
          <button className="text" onClick={() => inspect(largest)}>
            Buyer {largest + 1} <ArrowUpRight size={14} />
          </button>
        </div>
      )}
    </div>
  )
  return (
    <div className="checkPage">
      <div className="row between checkTop">
        {home}
        <button className="btn" onClick={() => shareOpen(true)}>
          <ShareArrow size={15} />
          Share
        </button>
      </div>
      {older && (
        <button className="newer" onClick={() => navigate(checkPath(watch.latest))}>
          A newer check is available in Following <ArrowRight size={15} />
        </button>
      )}
      {example && (
        <div className="recordedPair">
          <div>
            <span className="cap">
              <ClockFace size={14} /> Recorded watch <span>· {when(item.current.at)}</span>
            </span>
            <b aria-live="polite">
              {id === EXAMPLE_FIRST
                ? 'The first reading'
                : id === EXAMPLE_SECOND
                  ? 'Two buyers changed sides'
                  : 'The change held. Layover sent an alert.'}
            </b>
          </div>
          <div className="row">
            {[
              [EXAMPLE_FIRST, 'First check'],
              [EXAMPLE_SECOND, '+5 min'],
              [EXAMPLE_CONFIRMED, '+15 min'],
            ].map(([key, label]) => (
              <button
                key={key}
                className="chip"
                aria-pressed={id === key}
                onClick={() => {
                  if (id !== key && !busy) navigate(checkPath(key), { keepScroll: true })
                }}
                disabled={!!busy}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="checkHero answer">
        <div className="reading">
          <div className="row tokenHead">
            <Avatar mint={pool.mint} symbol={pool.symbol} />
            <div>
              <div className="row">
                <strong>
                  {pool.symbol} <span>/ {pool.quote}</span>
                </strong>{' '}
                <span className="venue">{pool.venue}</span>
              </div>
              <div className="row">
                <ID type="token" value={pool.mint} />
                <CopyButton iconOnly text={pool.mint} label="Copy token address" />
              </div>
            </div>
          </div>
          {total ? (
            <>
              <h1>
                <em>
                  {kept} of {total}
                </em>{' '}
                {total === 1 ? 'buyer' : 'buyers'}
                <br />
                {example || current.at < Date.now() / 1000 - 120
                  ? 'held'
                  : kept === 1
                    ? 'holds'
                    : 'hold'}{' '}
                at least half.
              </h1>
              {!!unknown && (
                <p className="partial">
                  We couldn’t verify {unknown} of {total} balances. The confirmed count could be higher.
                </p>
              )}
              <p>
                We checked {total} {total === 1 ? 'account' : 'accounts'} from {buys.length} buys made{' '}
                {windowAge(item)}.
              </p>
              {!!(uncertain + pass) && (
                <p className="partial">
                  {[
                    uncertain ? uncertain + ' unverified' : '',
                    pass ? pass + ' with no net gain to a signer' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  . Excluded from the count.
                </p>
              )}
            </>
          ) : (
            <>
              <h1>No clear buyers to follow.</h1>
              <p>
                None of the {buys.length} sampled trades left a clear token increase with a signing
                wallet. Try another pool or look at the transactions below.
              </p>
            </>
          )}
        </div>
        {example && chart}
        {total > 0 && (
          <div className="followup">
            {previous && (
              <div className="comparison">
                <b>{stats.sameCount ? 'Same count, different buyers.' : 'Since ' + when(previous.at)}</b>
                {stats.sameCount &&
                  stats.priorShare !== null &&
                  share !== null &&
                  rate(share) !== rate(stats.priorShare) && (
                    <p>
                      The share of tokens left went from {rate(stats.priorShare)} to {rate(share)}.
                    </p>
                  )}
                {changes.length > 0 && changes.length <= 2 ? (
                  changes.map((change) => {
                    const i = item.buyers.indexOf(change.buyer)
                    return (
                      <button
                        key={i}
                        className={'moveProof ' + (change.up ? 'rise' : 'fall')}
                        onFocus={() => trace(i)}
                        onBlur={() => trace(undefined)}
                        onMouseEnter={() => trace(i)}
                        onMouseLeave={() => trace(undefined)}
                        onClick={() => inspect(i)}
                      >
                        <ArrowUpRight size={15} />
                        <span>
                          Buyer {i + 1} <span>({money(stats.dollars[i])})</span>{' '}
                          {change.up ? 'reached half again' : 'fell below half'}
                        </span>
                        <span className="inspectLabel">Details</span>
                      </button>
                    )
                  })
                ) : (
                  <p>{changesText({ ...stats, comparable: comparable ?? 0 })}</p>
                )}
                {comparable !== total && !!comparable && (
                  <span>
                    Compared {comparable} of {total}.{' '}
                  </span>
                )}
                {stats.sameCount && <span>Compared with {when(previous.at)}</span>}
              </div>
            )}
            <div className="row actions">
              {example ? null : watch ? (
                <button className="btn watched" onClick={() => navigate('/following')}>
                  <Done size={16} />
                  {watch.due ? 'Watching' : 'Saved'} <ArrowRight size={15} />
                </button>
              ) : (
                <button
                  className="btn primary"
                  onClick={() => act('save')}
                  disabled={!!busy || !tracking}
                >
                  <Bell size={17} />
                  {busy === 'save' ? 'Saving…' : 'Watch for 24h'}
                </button>
              )}
              <button
                className={'btn' + (example ? ' primary' : '')}
                disabled={!!busy}
                onClick={() => act('again')}
              >
                <RefreshCw size={15} className={busy === 'again' ? 'spinner' : ''} />
                {busy === 'again' ? 'Checking…' : example ? 'Check these buyers now' : 'Check again'}
              </button>
            </div>
            {issue && <Warning message={issue} />}
            <div className="actionHelp">
              {example ? (
                'Compare this recording with a fresh Solana balance check.'
              ) : watch ? (
                <>
                  {nextUpdate(watch)} ·{' '}
                  <button className="text" onClick={() => navigate('/following')}>
                    Manage in Following
                  </button>
                </>
              ) : (
                'Get a 24-hour recap in your Inbox here. We’ll flag the first change that lasts two checks.'
              )}
            </div>
            {watch && tracking && !example && (
              <SourceLabel watch={watch} refresh={refresh} choices={tracking} />
            )}
          </div>
        )}
        {!example && chart}
      </div>
      <div className="checkBottom">
        {watch && <History watch={watch} id={item.id} />}
        <BuyerDetails
          item={item}
          stats={stats}
          active={active}
          choose={(i) => pick(active === i ? undefined : i)}
        />
        <button className="text otherTime" onClick={() => market(pool.address)}>
          Pick another time for this pool <ArrowRight size={15} />
        </button>
      </div>
      {sharing && <Share m={item} close={() => shareOpen(false)} />}
    </div>
  )
}
