import { useState, useEffect } from 'react'
import {
  ArrowRight,
  Download,
  Bell,
  BellRing,
  Bookmark,
  Check,
  CircleHelp,
  Clock3,
  Copy,
  ExternalLink,
  Link2,
  MailOpen,
  Plus,
  Radio,
  Send,
  Trash2,
  Unlink,
} from 'lucide-react'
import { duration } from '../src/shared/types'
import type { DeskData, Move, Watch, Preferences, LinkResult } from '../src/shared/types'
import { brief, pct } from '../src/shared/analysis'
import { api, clock, date, errorText, jump, navigate, timeAgo } from './lib'
import { Avatar, CopyButton, Modal, Switch, Warning } from './pieces'

export type Save = (id: string, settings: Preferences | null) => Promise<void>
const modes = [
  [
    'change',
    'Any change',
    'Let me know about a departure, a second wave or a single buyer changing the trend.',
  ],
  [
    'departure',
    'Original buyers fade',
    'Fewer than half of five or more original accounts qualify at two checks in a row.',
  ],
  [
    'arrival',
    'A second wave arrives',
    'The same later buyers qualify twice, at least three accounts and half the size of the original group.',
  ],
] as const

export function WatchSheet({
  m,
  min,
  active,
  save,
  close,
}: {
  m: Move
  min: number
  active?: Watch
  save: Save
  close: () => void
}) {
  const [mode, choose] = useState<Preferences['mode']>(active?.mode ?? 'change')
  const [floor, set] = useState(active?.min ?? min)
  const [source, label] = useState(active?.sourceLabel ?? '')
  const [busy, mark] = useState(false),
    [error, report] = useState('')
  const done = m.recorded || m.points.at(-1)!.elapsed >= 86400
  const go = async (remove = false) => {
    mark(true)
    report('')
    try {
      await save(m.id, remove ? null : { mode, min: floor, sourceLabel: source.trim() })
      close()
    } catch (e) {
      report(errorText(e))
      mark(false)
    }
  }
  return (
    <Modal
      title={
        done
          ? active
            ? 'Saved receipt'
            : 'Save this receipt'
          : active
            ? 'Manage follow'
            : 'Follow this move'
      }
      close={close}
    >
      <p className="smallCopy">
        {m.pool.symbol} / {m.pool.quote} · {m.pool.venue} · {date(m.at)} {clock(m.at)} UTC
      </p>
      {done ? (
        <p className="notice">
          This {m.recorded ? 'replay' : '24-hour receipt'} is complete. Save it in Following to review it
          later. It won’t send alerts.
        </p>
      ) : (
        <>
          <div className="modeList">
            {modes.map(([value, title, line]) => (
              <button key={value} aria-pressed={value === mode} onClick={() => choose(value)}>
                {mode === value ? <Check size={18} /> : <span className="radioDot" />}
                <span>
                  <b>{title}</b>
                  <small>{line}</small>
                </span>
              </button>
            ))}
          </div>
          <Switch on={floor > 0} toggle={() => set(floor ? 0 : 5)}>
            Require a $5 increase at the alert price
          </Switch>
          <p className="helper">
            Future checks run through {date(m.at + 86400)} at {clock(m.at)} UTC. Each type of alert can
            fire once. Missing data pauses alerts. Your inbox is linked to this browser.
          </p>
        </>
      )}
      {!m.recorded && (
        <div className="privateSource">
          <label>
            Where did you see this move? <small>Optional</small>
            <input
              type="text"
              value={source}
              onChange={(e) => label(e.target.value)}
              placeholder="e.g. Morning scan or Group chat"
              maxLength={40}
              autoComplete="off"
            />
          </label>
          <p className="helper">
            Use the same label to compare calls after 15 minutes in Following. Labels stay private and
            never appear on receipts.
          </p>
        </div>
      )}
      {error && <Warning message={error} />}
      <div className="row end formEnd">
        {active && (
          <button className="btn muted" disabled={busy} onClick={() => go(true)}>
            <Trash2 size={15} />
            {done ? 'Remove' : 'Unfollow'}
          </button>
        )}
        {(!m.recorded || !active) && (
          <button className="btn primary" disabled={busy} onClick={() => go()}>
            {done ? <Bookmark size={16} /> : <BellRing size={16} />}
            {busy ? 'Saving…' : active ? 'Save changes' : done ? 'Save to Following' : 'Follow this move'}
          </button>
        )}
      </div>
    </Modal>
  )
}

export function Share({
  m,
  elapsed,
  min,
  close,
}: {
  m: Move
  elapsed: number
  min: number
  close: () => void
}) {
  const [live, set] = useState(false)
  const url = location.origin + jump(m.id, live ? undefined : elapsed, min)
  const summary = brief(m, elapsed, min)
  const [poster, setPoster] = useState('')
  const [warning, show] = useState(false)
  useEffect(() => {
    let active = true,
      current = ''
    setPoster('')
    import('./card')
      .then(({ card }) => card(m, elapsed, min, url))
      .then((png) => {
        if (active) {
          current = URL.createObjectURL(png)
          setPoster(current)
        }
      })
      .catch(() => show(true))
    return () => {
      active = false
      if (current) URL.revokeObjectURL(current)
    }
  }, [m.id, url, elapsed, min])
  return (
    <Modal title="Share a receipt" close={close}>
      <p className="smallCopy">
        Anyone with this link can inspect the public account data and save their own watch. Your inbox and
        other follows stay private.
      </p>
      {poster ? (
        <img className="poster" src={poster} alt={summary} />
      ) : (
        <div className="quote">
          <p>{summary}</p>
        </div>
      )}
      {warning && <p className="helper">Image export unavailable. The link and text still work.</p>}
      {!m.recorded && (
        <Switch on={live} toggle={() => set(!live)}>
          Open the latest available checkpoint
        </Switch>
      )}
      <div className="row sharelink">
        <input aria-label="Receipt link" readOnly value={url} onFocus={(e) => e.target.select()} />
        <CopyButton label="Copy link" text={url} className="btn primary" />
      </div>
      <div className="row spread exportActions">
        {poster && (
          <a href={poster} download={'layover-' + m.id + '-' + elapsed + '.png'} className="text">
            <Download size={15} /> Save PNG
          </a>
        )}
        <CopyButton label="Copy summary" text={summary + '\n' + url} className="text" />
        <a className="row text" href={url} target="_blank" rel="noreferrer">
          Preview <ExternalLink size={14} />
        </a>
      </div>
      <p className="helper">
        {m.recorded
          ? 'Recorded example · fixed through ' + duration(m.points.at(-1)!.elapsed) + '.'
          : 'This link lasts 30 days after the last update. Active follows keep the receipt current for its first 24 hours.'}
      </p>
    </Modal>
  )
}

function Sources({ watches }: { watches: Watch[] }) {
  const groups = new Map<string, Watch[]>()
  for (const w of watches) {
    if (w.recorded || !w.sourceLabel || !w.comparison) continue
    // Separate a five-buy group from a twenty-buy group on the same source.
    const key = w.sample + ' ' + w.sourceLabel.toLowerCase()
    const rows = groups.get(key) ?? []
    rows.push(w)
    groups.set(key, rows)
  }
  if (!groups.size) return null
  return (
    <section className="sourceReport">
      <div className="cap">Private source comparison · +15m</div>
      <h2>Which calls kept half their original buyers?</h2>
      <p className="smallCopy">
        We compare moves with the same sample size at 15 minutes. Each needs five or more original
        accounts and complete data. All positive increases count, regardless of your $5 alert setting.
      </p>
      {[...groups].map(([key, items]) => {
        const rows = items.flatMap((w) => (typeof w.comparison === 'object' ? [w.comparison] : []))
        const kept = rows.filter((c) => c.retained * 2 >= c.original).length
        const pending = items.filter((w) => w.comparison === 'waiting').length
        const skipped = items.length - rows.length - pending
        return (
          <details className="sourceGroup" key={key}>
            <summary>
              <div>
                <b>{items[0].sourceLabel}</b>
                <span className="minor">{items[0].sample} buys per move</span>
              </div>
              <div className="resultStrip" aria-hidden="true">
                {items.map((w) => (
                  <i
                    className={
                      typeof w.comparison === 'object'
                        ? w.comparison.retained * 2 >= w.comparison.original
                          ? 'held'
                          : 'faded'
                        : 'emptyMark'
                    }
                    key={w.id}
                  />
                ))}
              </div>
              <div>
                <b>{rows.length ? kept + ' of ' + rows.length + ' moves' : 'No results yet'}</b>
                <span className="minor">{pending + ' waiting · ' + skipped + ' excluded'}</span>
              </div>
              <ArrowRight size={17} />
            </summary>
            {items.map((w) => {
              const result = w.comparison
              const valid = typeof result === 'object'
              return (
                <button
                  key={w.id}
                  className="sourceDetail"
                  onClick={() => navigate(jump(w.id, valid ? 900 : undefined, 0))}
                >
                  <span>
                    {w.symbol}{' '}
                    <small>
                      · {date(w.at)} {clock(w.at, false)} UTC
                    </small>
                  </span>
                  <span>
                    {valid
                      ? result.retained +
                        ' of ' +
                        result.original +
                        ' qualified · ' +
                        result.later +
                        ' later'
                      : result === 'waiting'
                        ? 'Waiting for +15m'
                        : result === 'small'
                          ? 'Fewer than 5 originals'
                          : 'Incomplete data'}
                  </span>
                  <ArrowRight size={14} />
                </button>
              )
            })}
          </details>
        )
      })}
      <p className="helper">
        Based only on moves you saved. Open a label to check the individual receipts.
      </p>
    </section>
  )
}

export function Following({
  d,
  open,
  telegram,
}: {
  d: DeskData
  open: () => void
  telegram: () => void
}) {
  return (
    <div className="page">
      <div className="row between pageHead">
        <div>
          <div className="cap">Private · this browser</div>
          <h1>Following</h1>
        </div>
        <div className="row">
          <button className="btn" onClick={telegram}>
            <Send size={16} />
            {d.telegram.linked ? 'Telegram linked' : 'Telegram'}
          </button>
          <button onClick={open} className="btn primary">
            <Plus size={17} /> New move
          </button>
        </div>
      </div>
      {d.telegram.failed && (
        <p className="notice">
          Telegram couldn’t deliver a recent alert. Your inbox still has the update.
        </p>
      )}
      {d.pending?.map((job) => (
        <button className="inboxRow" key={job.id} onClick={() => navigate(jump(job.id))}>
          <Avatar symbol={job.symbol ?? '?'} />
          <div>
            <h3>
              {job.symbol} · {job.sample} buys {job.at ? '· ' + clock(job.at) + ' UTC' : ''}
            </h3>
            <p>
              {job.failed
                ? 'Verification paused. Open this move to retry.'
                : job.phase + ' · ' + job.checks + ' reads complete'}
            </p>
          </div>
          <ArrowRight size={18} />
        </button>
      ))}
      {d.watches.length ? (
        <>
          <div className="listCards">
            {d.watches.map((w) => (
              <button
                className="watchRow"
                key={w.id}
                onClick={() => navigate(jump(w.id, undefined, w.min))}
              >
                <Avatar symbol={w.symbol} />
                <div>
                  <h3>
                    {w.symbol} <small>/ {w.quote}</small>
                  </h3>
                  <div className="minor">
                    {w.venue} · {date(w.at)} {clock(w.at, false)} UTC
                  </div>
                  {w.sourceLabel && <div className="minor sourceName">{w.sourceLabel}</div>}
                </div>
                <div>
                  <b>
                    {w.retained} / {w.original}
                  </b>
                  <span className="minor">Originals above start</span>
                </div>
                <div>
                  <b className="orange">{w.joined}</b>
                  <span className="minor">Later arrivals</span>
                </div>
                <div>
                  <b>{pct(w.priceChange)}</b>
                  <span className="minor">Price · {duration(w.elapsed)}</span>
                </div>
                <div className="watchStatus">
                  {w.recorded ? (
                    <>
                      <Bookmark size={15} /> Replay
                    </>
                  ) : w.delayed ? (
                    <>
                      <CircleHelp size={16} /> Delayed
                    </>
                  ) : w.next ? (
                    <>
                      <Radio size={16} /> Following
                    </>
                  ) : (
                    <>
                      <Check size={16} /> Complete
                    </>
                  )}
                  {w.partial && <span className="minor">Partial data</span>}
                </div>
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
          <p className="helper">
            Open a receipt to edit alerts, label the source of a live move or remove it. Checks run for 24
            hours after the original alert.
          </p>
          <Sources watches={d.watches} />
        </>
      ) : (
        !d.pending?.length && (
          <div className="blank">
            <Bookmark size={28} />
            <h2>Your first move starts here.</h2>
            <p>
              Pick a market moment, then follow the accounts behind it. We’ll keep checking while you’re
              away.
            </p>
            <button className="btn primary" onClick={open}>
              Explore markets <ArrowRight size={16} />
            </button>
          </div>
        )
      )}
    </div>
  )
}

export function Inbox({ d, read }: { d: DeskData; read: () => void }) {
  return (
    <div className="page">
      <div className="row between pageHead">
        <div>
          <div className="cap">Changes since you left</div>
          <h1>Inbox</h1>
        </div>
        {d.messages.some((x) => !x.read) && (
          <button className="btn" onClick={read}>
            <MailOpen size={16} /> Mark all read
          </button>
        )}
      </div>
      {d.messages.length ? (
        <div>
          {d.messages.map((x) => (
            <button
              key={x.key}
              className="inboxRow"
              onClick={() => navigate(jump(x.id, x.elapsed, x.min))}
            >
              <Avatar symbol={x.symbol} />
              <div>
                <div className="cap">
                  {x.symbol} · {timeAgo(x.time)} · {duration(x.elapsed)}{' '}
                  {!x.read && <span className="mint"> · New</span>}
                </div>
                <h3>{x.title}</h3>
                <p>{x.text}</p>
              </div>
              <ArrowRight size={18} />
            </button>
          ))}
        </div>
      ) : (
        <div className="blank">
          <Bell size={28} />
          <h2>No changes to report.</h2>
          <p>
            Only followed moves can send an update. We wait for a change to persist across two
            checkpoints.
          </p>
          <button className="btn" onClick={() => navigate('/following')}>
            View Following <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  )
}

export function Telegram({ d, refresh, close }: { d: DeskData; refresh: () => void; close: () => void }) {
  const [link, set] = useState(''),
    [error, warn] = useState(''),
    [busy, start] = useState(false)
  const config = d.telegram
  const pair = async () => {
    start(true)
    warn('')
    try {
      if (config.linked) {
        await api('telegram/link', 'DELETE')
        set('')
        refresh()
      } else set((await api<LinkResult>('telegram/link', 'POST', {})).link)
    } catch (e) {
      warn(errorText(e))
    } finally {
      start(false)
    }
  }
  return (
    <Modal title="Telegram delivery" close={close}>
      {config.enabled ? (
        <>
          <p className="smallCopy">
            {config.linked
              ? 'Your private Telegram chat receives change alerts. Disconnect at any time here or with /unlink.'
              : 'Connect a private chat with @' +
                config.bot +
                ' for the same alerts as your browser inbox. Use /watch and a mint, /list or /stop and the receipt ID.'}
          </p>
          {config.linked ? (
            <button className="btn full" onClick={pair} disabled={busy}>
              <Unlink size={16} /> Disconnect Telegram
            </button>
          ) : link ? (
            <>
              <a className="btn primary full" rel="noreferrer" target="_blank" href={link}>
                <Send size={16} /> Open Telegram
              </a>
              <p className="helper">
                Press Start in Telegram. Keep this one-time link private. It expires in 10 minutes.
              </p>
              <button className="text" onClick={refresh}>
                Check connection
              </button>
            </>
          ) : (
            <button className="btn primary full" onClick={pair} disabled={busy}>
              <Link2 size={16} /> Create private link
            </button>
          )}
        </>
      ) : (
        <>
          <p className="smallCopy">
            Your in-app inbox is ready. A Telegram bot hasn’t been connected to this deployment.
          </p>
          <p className="helper">
            The operator can enable private delivery with a dedicated bot and webhook. No Telegram account
            is needed to follow a move.
          </p>
        </>
      )}
      {error && <Warning message={error} />}
    </Modal>
  )
}

export function Help({ close, clear }: { close: () => void; clear: () => void }) {
  const [confirm, show] = useState(false)
  return (
    <Modal title="How Layover works" close={close}>
      <a className="btn full" href="/layover-demo.mp4" target="_blank" rel="noreferrer">
        Watch the demo · 1m 52s <ExternalLink size={15} />
      </a>
      <div className="guide">
        <div>
          <Clock3 />
          <div>
            <b>Choose the moment</b>
            <p>
              Search for a Solana market and select a settled trade. Layover saves the buys leading up to
              that moment.
            </p>
          </div>
        </div>
        <div>
          <Copy />
          <div>
            <b>Check the evidence</b>
            <p>
              Compare original accounts with later arrivals. Select a path for the underlying
              transactions. The Method tab explains balances and limits.
            </p>
          </div>
        </div>
        <div>
          <Bell />
          <div>
            <b>Follow the change</b>
            <p>
              Checks run at 5, 10, 15, 20, 30 and 60 minutes, then 2, 4, 8 and 24 hours. A second
              qualifying observation can trigger an update. A concentration alert needs at least three
              originals, a flat or rising net increase, and a fall of 30% or more when excluding the
              largest buyer.
            </p>
          </div>
        </div>
      </div>
      <p className="helper">
        A private cookie identifies your browser. Clearing it loses access to your follows. Market
        receipts contain public blockchain data and are accessible by link. This is research, and no
        wallet connection is required.
      </p>
      {confirm ? (
        <div className="row formEnd">
          <button className="btn" onClick={() => show(false)}>
            Cancel
          </button>
          <button className="btn orange" onClick={clear}>
            Delete follows, inbox and pairing
          </button>
        </div>
      ) : (
        <button className="text muted" onClick={() => show(true)}>
          <Trash2 size={14} /> Clear my private data
        </button>
      )}
    </Modal>
  )
}
