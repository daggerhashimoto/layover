import { useState } from 'react'
import { ArrowRight, ChevronRight, RefreshCw, Radio, Remove, Tag, Sweep } from './Icons'
import type { Check, Tracked } from '../src/shared/check'
import { checkPath, changesText, sizeChange } from '../src/shared/check'
import { short } from '../src/shared/types'
import { api, clock, date, errorText, navigate, timeAgo } from './lib'
import { Avatar, Warning } from './pieces'

export function nextUpdate(item: Tracked) {
  if (item.delayed) return item.due ? 'Delayed · retrying' : 'Couldn’t finish the watch'
  if (!item.due) return '24h complete'
  const mins = Math.ceil((item.due - Date.now() / 1000) / 60)
  return mins <= 0
    ? 'Checking now'
    : mins > 90
      ? 'Next check in ' + Math.floor(mins / 60) + 'h'
      : 'Next check in ' + mins + 'm'
}

export async function checkAgain(id: string, refresh: () => void) {
  const path = location.pathname
  const check = await api<Check>('checks/' + id, 'POST')
  refresh()
  if (location.pathname === path) navigate(checkPath(check.id))
}

export function SourceLabel({
  watch,
  refresh,
  choices,
}: {
  watch: Tracked
  refresh: () => void
  choices: Tracked[]
}) {
  const [editing, edit] = useState(false)
  const [value, type] = useState(watch.label ?? '')
  const [issue, warn] = useState('')
  const [busy, set] = useState(false)
  async function save() {
    set(true)
    try {
      await api('checks/' + watch.latest + '/label', 'PUT', { label: value })
      refresh()
      edit(false)
    } catch (e) {
      warn(errorText(e))
    } finally {
      set(false)
    }
  }
  const cancel = () => {
    edit(false)
    warn('')
  }
  const options = [...new Set(choices.flatMap((x) => (x.label ? [x.label] : [])))]
  return editing ? (
    <form
      className="sourceForm"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label>
        Where did you see this token?
        <input
          autoFocus
          autoComplete="off"
          maxLength={40}
          placeholder="e.g. Morning chat"
          value={value}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancel()
          }}
        />
      </label>
      {!!options.length && (
        <div className="row sourceOptions">
          {options.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => type(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      <small>Only in your Following list. Shared links leave this label out.</small>
      <div className="row">
        <button disabled={busy} type="submit" className="btn primary">
          {watch.label && !value.trim() ? 'Remove label' : 'Save label'}
        </button>
        <button type="button" className="text" onClick={cancel}>
          Cancel
        </button>
      </div>
      {issue && <Warning message={issue} />}
    </form>
  ) : (
    <button
      className="text labelButton"
      onClick={() => {
        type(watch.label ?? '')
        edit(true)
      }}
    >
      <Tag size={14} />
      {watch.label ? 'Private · ' + watch.label : 'Add a private source label'}
    </button>
  )
}

const since = (seconds: number) =>
  seconds >= 3600 ? Math.floor(seconds / 3600) + 'h' : Math.max(1, Math.round(seconds / 60)) + 'm'
export function History({ watch, id }: { watch: Tracked; id: string }) {
  const moments = watch.moments
  if (moments.length < 2) return null
  return (
    <section className="watchHistory">
      <div className="row between">
        <h2>Your 24-hour watch</h2>
        <span className="minor">At least half · {watch.total} buyers</span>
      </div>
      <div className="watchTimes">
        {moments.map((m) => (
          <button
            key={m.id}
            aria-pressed={id === m.id}
            onClick={() => navigate(checkPath(m.id))}
            title={date(m.at) + ' ' + clock(m.at) + ' UTC'}
          >
            <span>{m.id === watch.first ? 'Saved' : '+' + since(m.at - watch.started)}</span>
            <b>
              {m.kept}/{watch.total}
            </b>
            {!!m.unknown && <small>{m.unknown} unknown</small>}
          </button>
        ))}
      </div>
    </section>
  )
}

function Sources({ list }: { list: Tracked[] }) {
  const labels = new Map<string, Tracked[]>()
  for (const x of list) {
    if (!x.label) continue
    const key = x.label.toLowerCase()
    labels.set(key, [...(labels.get(key) ?? []), x])
  }
  if (!labels.size) return null
  return (
    <section className="compareLabels">
      <h2>How did your calls hold up?</h2>
      <p>
        Buyers still holding half, measured from when you saved each group. Tap a count for the evidence.
      </p>
      {[...labels].map(([key, items]) => (
        <section key={key}>
          <div className="comparisonRow">
            <b>{items[0].label}</b>
            <span>Saved</span>
            <span>+15m</span>
            <span>+24h</span>
          </div>
          {items.map((x) => (
            <div key={x.group} className="comparisonRow">
              <button onClick={() => navigate(checkPath(x.latest))}>
                <b>{x.symbol}</b>
                <small>
                  {date(x.started)} · {clock(x.started, false)}
                </small>
              </button>
              {[0, 900, 86400].map((offset) => {
                const at = x.started + offset
                const match = x.moments.find((m) =>
                  offset === 0 ? m.id === x.first : m.at >= at && m.at <= at + 300,
                )
                const skipped = x.incomplete || x.total < 5 || !!match?.unknown
                const pending = !match && !!x.due && Date.now() / 1000 <= at + 300
                return match && !skipped ? (
                  <button key={offset} onClick={() => navigate(checkPath(match.id))}>
                    {match.kept}/{x.total}
                  </button>
                ) : (
                  <span key={offset}>{pending && !skipped ? 'Soon' : '—'}</span>
                )
              })}
            </div>
          ))}
        </section>
      ))}
      <p>
        We leave a dash for missing checks, unverified buys, unknown balances or fewer than five buyers.
        Times are UTC. Each group covers its own sample of trades.
      </p>
    </section>
  )
}

export function TrackingList({
  list,
  refresh,
  compact = false,
}: {
  list: Tracked[]
  refresh: () => void
  compact?: boolean
}) {
  const [busy, set] = useState('')
  const [issue, warn] = useState('')
  const [removing, confirm] = useState('')
  const act = async (x: Tracked, remove = false) => {
    set(x.group)
    warn('')
    try {
      if (remove) {
        await api('checks/' + x.latest + '/watch', 'DELETE')
        refresh()
        confirm('')
      } else await checkAgain(x.latest, refresh)
    } catch (e) {
      warn(errorText(e))
    } finally {
      set('')
    }
  }
  const sorted = [...list].sort(
    (a, b) =>
      Number(!!b.due) - Number(!!a.due) ||
      Number(!!(b.fell + b.recovered)) - Number(!!(a.fell + a.recovered)) ||
      b.at - a.at,
  )
  return (
    <section className={'trackingList' + (compact ? ' frontList' : '')} aria-label="Watched buyers">
      <div className="row between trackingHead">
        <h2>
          <Sweep /> Since you saved them
        </h2>
        {compact ? (
          <button className="text" onClick={() => navigate('/following')}>
            All {list.length} <ArrowRight size={15} />
          </button>
        ) : (
          <span className="cap">Buyer checks</span>
        )}
      </div>
      {issue && <Warning message={issue} />}
      {(compact ? sorted.slice(0, 3) : sorted).map((x) => {
        const swapped = x.fell && x.fell === x.recovered && x.total === x.comparable
        return (
          <div key={x.group} className="watchGroup">
            <button className="trackGo" onClick={() => navigate(checkPath(x.latest))}>
              <div className="row">
                <Avatar mint={x.mint} symbol={x.symbol} small />
                <b>{x.symbol}</b>
                <span className="minor">{short(x.mint, 4)}</span>
                <ChevronRight size={16} className="push muted" />
              </div>
              <div className="watchAnswer">
                <strong>
                  {x.kept} of {x.total}
                </strong>{' '}
                at half or more{x.unknown ? ' · ' + x.unknown + ' unknown' : ''}
              </div>
              {x.label && <span className="tinyLabel">{x.label}</span>}
              <p className={x.fell || x.recovered ? 'changed' : ''}>
                {x.latest === x.first
                  ? 'Watching these same buyers for a day.'
                  : (swapped ? 'Same count, different buyers. ' : '') + changesText(x)}
              </p>
              {sizeChange(x) && (
                <p className="sizeTrend">
                  Buy size left <b>{sizeChange(x)}</b>
                </p>
              )}
            </button>
            <div className="watchLine row between">
              <span>
                {!!x.due && <Radio size={14} />}{' '}
                {x.latest === x.first ? nextUpdate(x) : 'Checked ' + timeAgo(x.at)}
                {!compact && x.latest !== x.first ? ' · ' + nextUpdate(x) : ''}
              </span>
              <button className="text" disabled={!!busy} onClick={() => act(x)}>
                <RefreshCw size={14} className={x.group === busy ? 'spinner' : ''} />
                Check again
              </button>
              {!compact && (
                <button
                  className="icon"
                  disabled={!!busy}
                  aria-label={'Remove ' + x.symbol + ' watch'}
                  onClick={() => confirm(removing === x.group ? '' : x.group)}
                >
                  <Remove size={15} />
                </button>
              )}
            </div>
            {removing === x.group && (
              <div className="stopGroup row">
                <span>Remove this group and stop updates?</span>
                <button className="text" onClick={() => confirm('')}>
                  Cancel
                </button>
                <button disabled={!!busy} className="text orange" onClick={() => act(x, true)}>
                  Remove
                </button>
              </div>
            )}
          </div>
        )
      })}
      {!compact && <Sources list={list} />}
    </section>
  )
}
