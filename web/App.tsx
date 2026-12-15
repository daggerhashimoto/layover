import { useEffect, useState } from 'react'
import {
  ArrowRight,
  InboxTray,
  Sweep,
  Bookmark,
  HelpIcon,
  Airfield,
  ExternalLink,
  Radio,
  Check,
} from './Icons'
import type { DeskData, Progress, Result } from '../src/shared/types'
import { ID_RE } from '../src/shared/types'
import { api, clock, errorText, navigate, useFeed, useLocation } from './lib'
import { Attribution, Busy, Finder, Logo, Warning } from './pieces'
import { Following, Help, Inbox, Telegram } from './Watch'
import type { Save } from './Watch'
import { MarketPicker } from './MarketPicker'
import { Receipt } from './Receipt'
import { Home } from './Home'
import { CheckView } from './CheckView'
import { CHECK_ID, isExample } from '../src/shared/check'

function ProgressView({
  job,
  retry,
  desk,
  save,
}: {
  job: Progress
  retry: () => void
  desk?: DeskData
  save: Save
}) {
  const [saving, busy] = useState(false),
    [issue, warn] = useState('')
  const active = desk?.pending?.some((p) => p.id === job.id)
  const pin = async () => {
    busy(true)
    warn('')
    try {
      await save(job.id, active ? null : { min: 0, mode: 'change' })
    } catch (e) {
      warn(errorText(e))
    } finally {
      busy(false)
    }
  }
  const phases = [
    'Preparing the tape',
    'Reading buy transactions',
    'Finding account activity',
    'Checking balances',
  ]
  return (
    <div className="verify">
      <div className="cap">
        <Radio size={16} />{' '}
        {job.at
          ? job.symbol + ' · ' + job.sample + ' buys · ' + clock(job.at) + ' UTC'
          : 'Solana · Finalized records'}
      </div>
      <h1>{job.failed ? 'Verification paused' : 'Tracing the buyers'}</h1>
      <p>
        {job.failed
          ? 'Your selected moment is saved. Retry to continue where you left off.'
          : active
            ? 'Find this move in Following. You can close this page while we verify the balances.'
            : 'Your moment is pinned. Save it to Following and come back whenever you like.'}
      </p>
      <div className="phases">
        {phases.map((x, i) => {
          const state = phases.indexOf(job.phase) - i
          return (
            <div key={i} className={state > 0 ? 'mint' : state < 0 ? 'muted' : ''}>
              {state > 0 ? <Check size={16} /> : <b>{i + 1}</b>}
              {x}
              {state === 0 && !job.failed && <i className="liveDot" />}
            </div>
          )
        })}
      </div>
      <div className="mono">
        {job.checks} reads complete {job.pending ? ' · ' + job.pending + ' remaining in this step' : ''}
      </div>
      {job.reason && (
        <Warning
          message={
            job.failed
              ? job.reason
              : 'Solana history is busy. ' +
                (job.retryAt && job.retryAt > Date.now() / 1000
                  ? 'Trying again in ' + Math.ceil(job.retryAt - Date.now() / 1000) + ' seconds.'
                  : 'Retrying automatically.')
          }
          retry={job.failed ? retry : undefined}
        />
      )}
      {issue && <Warning message={issue} />}
      {desk && (
        <div className="queueActions">
          <button className={'btn ' + (active ? '' : 'primary')} disabled={saving} onClick={pin}>
            <Bookmark size={16} />
            {saving ? 'Saving…' : active ? 'Unfollow' : 'Follow while checking'}
          </button>
          {active && (
            <button className="text" onClick={() => navigate('/following')}>
              View Following <ArrowRight size={16} />
            </button>
          )}
          {!active && (
            <p className="helper">
              Get persistent changes in this browser’s inbox for the first 24 hours after the alert. Edit
              your rules when verification finishes.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
export function App() {
  const url = useLocation()
  const [dialog, show] = useState<'market' | 'help' | 'telegram' | undefined>(
    url.searchParams.has('q') ? 'market' : undefined,
  )
  const [pick, setPool] = useState<string>()
  const [query, setQuery] = useState(url.searchParams.get('q') ?? '')
  const [issue, warning] = useState('')
  const [success, notify] = useState('')
  const locationPath = url.pathname
  const tab =
    locationPath === '/inbox' ? 'Inbox' : locationPath === '/following' ? 'Following' : 'Explore'
  const home = locationPath === '/' && !url.searchParams.has('t')
  const quick = locationPath.startsWith('/check/') ? locationPath.split('/')[2] : ''
  const id =
    locationPath === '/' && !home
      ? 'santa'
      : locationPath.startsWith('/r/')
        ? locationPath.split('/')[2]
        : ''
  const desk = useFeed<DeskData>('desk', (d) =>
    dialog === 'telegram' || d.pending?.length ? 5000 : d.tracking?.some((x) => x.due) ? 15000 : 30000,
  )
  const feed = useFeed<Result>(ID_RE.test(id) ? 'moves/' + id : null, (d) =>
    'job' in d
      ? d.job.failed
        ? 0
        : 1800
      : d.next
        ? Math.min(45000, Math.max(5000, d.next * 1000 - Date.now() + 1500))
        : 0,
  )
  const data = desk.data
  const saved = (data?.watches.length ?? 0) + (data?.pending?.length ?? 0) + (data?.tracking?.length ?? 0)
  const nowReady = feed.data && 'move' in feed.data && data?.pending?.some((x) => x.id === id)
  useEffect(() => {
    if (nowReady) desk.refresh()
  }, [nowReady, id])
  const unread = data?.messages.filter((x) => !x.read).length ?? 0
  const open = (address?: string) => {
    setPool(address)
    show('market')
  }
  const close = () => {
    show(undefined)
    setPool(undefined)
    setQuery('')
    if (url.searchParams.has('q')) history.replaceState({}, '', locationPath)
  }
  const save: Save = async (id, prefs) => {
    await api('follow/' + id, prefs ? 'PUT' : 'DELETE', prefs ?? undefined)
    desk.refresh()
    feed.refresh()
    notify(prefs ? 'Saved to Following' : 'Removed from Following')
  }
  async function action(path: string, method = 'POST') {
    try {
      await api(path, method)
      desk.refresh()
      feed.refresh()
      close()
    } catch (e) {
      warning(errorText(e))
    }
  }
  useEffect(() => {
    const hotkey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dialog === undefined) warning('')
      if (
        !document.querySelector('dialog[open]') &&
        (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key === 'k')) &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', hotkey)
    return () => window.removeEventListener('keydown', hotkey)
  }, [dialog])
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => notify(''), 3200)
      return () => clearTimeout(t)
    }
  }, [success])
  useEffect(() => {
    const result = feed.data
    if (quick) return
    document.title =
      (tab !== 'Explore'
        ? tab
        : result && 'move' in result
          ? result.move.pool.symbol + ' / ' + result.move.pool.quote
          : 'Who’s still holding?') + ' · Layover'
  }, [tab, feed.data, quick])
  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" aria-label="Layover home" onClick={() => navigate('/')}>
            <Logo />
          </button>
          <nav className="nav" aria-label="Primary">
            <button aria-current={tab === 'Explore' ? 'page' : undefined} onClick={() => navigate('/')}>
              <Airfield />
              Home
            </button>
            <button
              aria-current={tab === 'Following' ? 'page' : undefined}
              onClick={() => navigate('/following')}
            >
              <Sweep />
              Following{!!saved && <span className="count">{saved}</span>}
            </button>
            <button
              aria-current={tab === 'Inbox' ? 'page' : undefined}
              onClick={() => navigate('/inbox')}
            >
              <InboxTray />
              Inbox{!!unread && <span className="count mint">{unread}</span>}
            </button>
          </nav>
          <div className="row navEnd">
            <Finder open={() => open()} />
            <button onClick={() => show('help')} aria-label="How Layover works" className="icon">
              <HelpIcon size={20} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {issue && <Warning message={issue} retry={() => warning('')} />}
        {desk.error && <Warning message={desk.error} retry={desk.refresh} />}
        {tab === 'Explore' ? (
          home ? (
            <Home
              open={(s) => {
                setQuery(s)
                open()
              }}
              tracking={data?.tracking ?? []}
              refresh={desk.refresh}
            />
          ) : CHECK_ID.test(quick) ? (
            <CheckView
              key={isExample(quick) ? 'recorded' : quick}
              id={quick}
              tracking={data?.tracking}
              refresh={desk.refresh}
              market={open}
            />
          ) : !ID_RE.test(id) ? (
            <div className="blank">
              <h2>Receipt unavailable</h2>
              <button onClick={() => navigate('/')} className="btn">
                Check a token
              </button>
            </div>
          ) : (
            <>
              {feed.error && <Warning message={feed.error} retry={feed.refresh} />}
              {feed.data ? (
                'job' in feed.data ? (
                  <ProgressView
                    job={feed.data.job}
                    desk={data}
                    save={save}
                    retry={() => action('moves/' + id + '/retry')}
                  />
                ) : (
                  <Receipt
                    key={id}
                    data={feed.data}
                    url={url}
                    market={open}
                    watch={data?.watches.find((w) => w.id === id)}
                    save={save}
                  />
                )
              ) : (
                !feed.error && <Busy>Reading the receipt…</Busy>
              )}
            </>
          )
        ) : !data ? (
          <Busy>Opening your private desk…</Busy>
        ) : tab === 'Following' ? (
          <Following
            d={data}
            open={() => navigate('/')}
            telegram={() => show('telegram')}
            refresh={desk.refresh}
          />
        ) : (
          <Inbox d={data} read={(key) => action(key ? 'read/' + key : 'read')} />
        )}
      </main>
      <footer className="wrap row between">
        <div className="row">
          <a className="footmark" href="/" aria-label="Back to Layover home">
            <Logo />
          </a>
          <span>Solana · UTC</span>
        </div>
        <div className="row sources">
          <Attribution />
          <span>·</span>
          <a href="https://www.geckoterminal.com/solana" target="_blank" rel="noreferrer">
            GeckoTerminal
          </a>
          <span>·</span>
          <a href="https://solana.com/docs/rpc" target="_blank" rel="noreferrer">
            Solana RPC <ExternalLink size={12} />
          </a>
        </div>
      </footer>
      {dialog === 'market' && <MarketPicker close={close} pool={pick} query={query} />}
      {dialog === 'help' && <Help close={close} clear={() => action('desk', 'DELETE')} />}
      {dialog === 'telegram' && data && <Telegram d={data} refresh={desk.refresh} close={close} />}
      {success && (
        <div role="status" className="toast">
          <Check size={16} />
          {success}
          <button
            className="row"
            onClick={() => {
              navigate('/following')
              notify('')
            }}
          >
            View <ArrowRight size={13} />
          </button>
        </div>
      )}
    </>
  )
}
