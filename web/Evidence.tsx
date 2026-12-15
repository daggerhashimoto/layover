import { useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, ExternalLink, Search } from 'lucide-react'
import type { Move, Account } from '../src/shared/types'
import { duration, short } from '../src/shared/types'
import { lastStep } from '../src/shared/analysis'
import type { Reading } from '../src/shared/analysis'
import { clock, compact, date, money, num, poolLink, sol } from './lib'
import { CopyButton, ID, Modal } from './pieces'

const status = (r: Reading, a: Account) => {
  if (!r.known(a) || a.missing.includes(0)) return 'Unknown'
  if (r.returned.includes(a)) return 'Returned'
  if (r.kept.includes(a)) return 'Original'
  if (r.joined.includes(a)) return 'Joined'
  if (r.left.includes(a)) return 'Left'
  return 'Below'
}
const fmt = (n: number) => (n > 0 ? '+' : '') + compact(n)
const amount = (z: string, d: number) => Number(z) / 10 ** d

export function Evidence({
  move: m,
  r,
  select,
  tab,
  set,
}: {
  move: Move
  r: Reading
  select: (a: Account) => void
  tab: string
  set: (s: string) => void
}) {
  const [q, search] = useState(''),
    [more, show] = useState(false)
  const [which, filter] = useState('All')
  const opts = ['All', 'Original', 'Joined', 'Left', ...(r.returned.length ? ['Returned'] : [])]
  const active = opts.includes(which) ? which : 'All'
  const term = q.trim().toLowerCase()
  const sorted = r.accounts
    .filter(
      (a) =>
        [a.account, a.owner].some((x) => x.toLowerCase().includes(term)) &&
        (active === 'All' || status(r, a) === active),
    )
    .sort((a, b) => Number(a.group === 'later') - Number(b.group === 'later') || r.now(b) - r.now(a))
  const trades = m.original
    .concat(r.after)
    .filter((x) => [x.sig, x.owner ?? '', x.account ?? ''].some((t) => t.toLowerCase().includes(term)))
  const total = tab === 'Accounts' ? sorted.length : trades.length
  const n = more ? total : 6
  return (
    <section className="evidence" id="evidence">
      <div className="row between evidenceHead">
        <div className="row underTabs">
          {['Accounts', 'Buys', 'Method'].map((t, i) => (
            <button
              key={t}
              onClick={() => {
                set(t)
                search('')
                show(false)
                filter('All')
              }}
              aria-pressed={tab === t}
            >
              {t}
              {i < 2 && <span>{i ? m.original.length + r.after.length : r.accounts.length}</span>}
            </button>
          ))}
        </div>
        {tab !== 'Method' && (
          <label className="row fieldSmall">
            <Search size={15} />
            <input
              aria-label="Filter evidence"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder={tab === 'Accounts' ? 'Find an address' : 'Find a transaction'}
            />
          </label>
        )}
      </div>
      {tab === 'Accounts' && (
        <>
          <div className="row filterList">
            {opts.map((f) => (
              <button key={f} className="chip" aria-pressed={active === f} onClick={() => filter(f)}>
                {f}
              </button>
            ))}
          </div>
          <div className="tableWrap evidenceAccounts">
            <table>
              <thead>
                <tr>
                  <th>Signer</th>
                  <th>State</th>
                  <th className="right">Starting tokens</th>
                  <th className="right">Tokens now</th>
                  <th className="right">Net change</th>
                  <th>Checks</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, n).map((a) => {
                  const s = status(r, a),
                    last = r.point.elapsed
                      ? lastStep(a, r.when)
                      : a.steps.findLast((x) => x.slot <= m.slot)
                  return (
                    <tr key={a.account} className="rowLink" onClick={() => select(a)}>
                      <td>
                        <button className="addr">{short(a.owner, 6)}</button>{' '}
                        {a === r.top && <span className="leader">Largest</span>}
                      </td>
                      <td>
                        <span className={'state ' + s.toLowerCase()}>{s}</span>
                      </td>
                      <td className="right">
                        {a.missing.includes(0) ? '—' : compact(amount(a.start, m.decimals))}
                      </td>
                      <td className="right">
                        {last && s !== 'Unknown' ? compact(amount(last.post, m.decimals)) : '—'}
                      </td>
                      <td className={'right ' + (r.now(a) > 0 ? 'mint' : 'muted')}>
                        {s === 'Unknown' ? '—' : fmt(r.now(a))}
                      </td>
                      <td>
                        <span
                          className="pastChecks"
                          role="img"
                          aria-label={r
                            .history(a)
                            .map((s) => duration(s.elapsed) + ' ' + s.stage)
                            .join(', ')}
                        >
                          {r.history(a).map((s) => (
                            <i
                              key={s.elapsed}
                              data-stage={s.stage}
                              title={duration(s.elapsed) + ' · ' + s.stage}
                            />
                          ))}
                        </span>
                      </td>
                      <td>
                        <ChevronRight size={15} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === 'Buys' && (
        <div className="tableWrap evidenceBuys">
          <table>
            <thead>
              <tr>
                <th>Buy · UTC</th>
                <th>Group</th>
                <th className="right">Buy size</th>
                <th>Result</th>
                <th>Signer</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {trades.slice(0, n).map((b) => (
                <tr key={b.sig}>
                  <td>{clock(b.time)}</td>
                  <td>{b.slot <= m.slot ? 'At alert' : 'Later'}</td>
                  <td className="right">{money(b.usd)}</td>
                  <td>
                    {
                      {
                        credit: 'Net credit',
                        route: 'Routed credit',
                        pass: 'No signer gain',
                        unclear: 'Unresolved',
                        pending: 'Checking',
                      }[b.outcome]
                    }
                  </td>
                  <td>{b.owner ? <ID value={b.owner} /> : '—'}</td>
                  <td>
                    <ID value={b.sig} type="tx" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'Method' ? (
        <Method m={m} r={r} />
      ) : (
        <>
          {total === 0 && (
            <div className="empty">No matching {tab.toLowerCase()} at this checkpoint.</div>
          )}
          {total > 6 && (
            <button className="expand" onClick={() => show(!more)}>
              {more ? 'Show fewer' : 'Show all ' + total + ' ' + tab.toLowerCase()}{' '}
              <ChevronDown size={15} />
            </button>
          )}
          <p className="helper">
            One signer can operate multiple addresses. Balances can change through transfers, swaps or
            repeat buys. Select Method for the calculation.
          </p>
        </>
      )}
    </section>
  )
}

export function Method({ m, r }: { m: Move; r: Reading }) {
  return (
    <div className="method">
      <section>
        <h3>What’s in the sample?</h3>
        <p>
          {m.sample} buy transactions in the selected {m.pool.venue} pool through {date(m.at)} at{' '}
          {clock(m.at)} UTC. Each buy is counted once per transaction. We check up to the first 32 later
          buy transactions in that pool.{' '}
          {m.recorded
            ? 'This recording ends at ' + duration(m.points.at(-1)!.elapsed) + '.'
            : 'A follow checks the original and later accounts for up to 24 hours.'}
        </p>
        <p className="row">
          <a href={poolLink(m.pool.address)} target="_blank" rel="noreferrer">
            Open pool <ExternalLink size={13} />
          </a>{' '}
          <ID value={m.anchorSig} type="tx" label="Alert trade" />
        </p>
      </section>
      <section>
        <h3>Who qualifies?</h3>
        <p>
          We compare the signer’s token balances before and after the full Solana transaction. We follow
          one credited token account per qualifying signer. No signer gain, multiple possible recipients
          or incomplete records never count as a new buyer.
        </p>
        <p>
          Each original account starts just before its first sampled buy. A later buyer starts at the
          alert balance. Its first later buy must already have happened to be counted.
        </p>
        <p>
          Blue dashed paths mark original accounts that qualify now after missing the threshold at an
          earlier check. Changes between observations can go undetected.
        </p>
      </section>
      <section>
        <h3>What does “left” mean?</h3>
        <p>
          It means the account no longer clears the chosen increase at this checkpoint. We use the alert
          price for both sides of the $5 test. Only original accounts that qualified at the alert enter
          the retention test. A transfer or a return to the starting balance can change the count.
        </p>
        <p>
          Net change sums the original group’s differences from baseline, including any negatives. The
          largest buyer is ranked by credited token amount in the original buys. Excluding it changes both
          sums, with no change to historical prices.
        </p>
        <p>
          A drop beyond 100% means the group held fewer tokens than before the sampled buys. This measures
          token balances. It does not measure investment returns.
        </p>
      </section>
      <section>
        <h3>How reliable is this reading?</h3>
        <p>
          {r.unverified} unresolved purchases and {r.missing} unknown balances at this checkpoint.{' '}
          {r.point.gap
            ? 'The recent trade feed did not cover the full interval. Change alerts are paused.'
            : 'Account activity is checked across venues using finalized Solana records.'}{' '}
          The pool price uses the last observed trade at or before the checkpoint. Addresses do not
          establish how many people participated or why.
        </p>
        {!r.point.gap && (
          <p>
            Last observed price at {date(r.point.priceTime)} {clock(r.point.priceTime)} UTC ·{' '}
            <ID value={r.point.priceSig} type="tx" label="Price transaction" />
          </p>
        )}
        <p>
          <a href={'/api/moves/' + m.id} target="_blank" rel="noreferrer">
            Open receipt data <ArrowUpRight size={14} />
          </a>
        </p>
      </section>
    </div>
  )
}

export function AccountSheet({ m, r, a, close }: { m: Move; r: Reading; a: Account; close: () => void }) {
  const rows = a.steps.filter((s) => (r.point.elapsed ? s.time <= r.when : s.slot <= m.slot))
  return (
    <Modal title="Account trail" wide close={close}>
      <div className="addressBlock">
        <div>
          <span>Signer</span>
          <ID value={a.owner} />
          <CopyButton label="Copy signer" text={a.owner} iconOnly />
        </div>
        <div>
          <span>Token account</span>
          <ID value={a.account} />
          <CopyButton label="Copy token account" text={a.account} iconOnly />
        </div>
        <div>
          <span>First buy</span>
          <ID value={a.first} type="tx" />
          <a href={sol(a.first)} aria-label="View first buy on Solscan" target="_blank" rel="noreferrer">
            <ArrowUpRight size={14} />
          </a>
        </div>
      </div>
      <div className="trailTotal">
        <span className="cap">
          {status(r, a)} · net {m.pool.symbol}
        </span>
        <h2>{status(r, a) === 'Unknown' ? 'Unknown' : fmt(r.now(a))}</h2>
        <p>
          {a.group === 'original'
            ? 'Measured from just before the first sampled buy.'
            : 'Measured from the account’s balance at the alert.'}
        </p>
        <div className="trailHistory">
          {r
            .history(a)
            .filter((s) => s.stage !== 'before')
            .map((s) => (
              <span
                key={s.elapsed}
                data-stage={s.stage}
                aria-label={duration(s.elapsed) + ' ' + s.stage}
                title={s.stage}
              >
                {duration(s.elapsed)}
                {s.stage === 'unknown' ? ' ?' : ''}
              </span>
            ))}
        </div>
        <p className="helper">
          Green marks qualifying checks. A crossed-out time marks a balance below the cutoff.
        </p>
      </div>
      <p className="helper">
        {a.sparse
          ? 'Showing the buys and the balance observations used for the checkpoints.'
          : 'Recorded account activity through this checkpoint.'}{' '}
        All times UTC.
      </p>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th className="right">Before</th>
              <th className="right">After</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.sig}>
                <td>{clock(s.time)}</td>
                <td className="right">{num(amount(s.pre, m.decimals), m.decimals)}</td>
                <td className="right">{num(amount(s.post, m.decimals), m.decimals)}</td>
                <td>
                  <ID type="tx" value={s.sig} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
