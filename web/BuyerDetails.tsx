import { ChevronDown, ArrowUpRight, Passport } from './Icons'
import type { Check, Summary } from '../src/shared/check'
import { clock, date, money, poolLink, price } from './lib'
import { Attribution, ID } from './pieces'
import { portion } from './BuyerFlow'

export function quantity(raw: string | null, decimals: number) {
  if (raw === null) return 'Unknown'
  const padded = raw.padStart(decimals + 1, '0')
  const integer = BigInt(padded.slice(0, padded.length - decimals)).toLocaleString('en-US')
  const fraction = decimals ? padded.slice(-decimals).replace(/0+$/, '') : ''
  return integer + (fraction ? '.' + fraction : '')
}
export const when = (s: number) => date(s) + ' · ' + clock(s) + ' UTC'

export function BuyerDetails({
  item,
  stats,
  active,
  choose,
}: {
  item: Check
  stats: Summary
  active?: number
  choose: (i: number) => void
}) {
  const { pool, current, previous, buys } = item
  const { rows, changes, anchor } = stats
  const list = rows.map((row, i) => ({
    row,
    i,
    shift: changes.find((c) => c.buyer.account === row.buyer.account),
  }))
  list.sort((a, b) => Number(!!b.shift) - Number(!!a.shift))
  const quote = current.quote
  return (
    <section className="proof">
      {!!rows.length && (
        <>
          <div className="row between proofTitle">
            <h2>
              <Passport /> Buyer balances
            </h2>
            <span>Amounts in {pool.symbol}</span>
          </div>
          <p>
            Each row follows one receiving account. A transfer can look like a sale, and a new deposit can
            replace a balance.
          </p>
          {list.map(({ row, i, shift }) => {
            const { buyer, state, fraction } = row
            const value = (s: string | null) => quantity(s, buyer.decimals)
            const opened = i === active
            return (
              <div className={'buyerRow' + (opened ? ' expanded' : '')} key={buyer.account}>
                <button
                  onClick={() => choose(i)}
                  aria-expanded={opened}
                  id={'buyer-' + i}
                  aria-controls={'balance-' + i}
                >
                  <span className="buyerIndex">{String(i + 1).padStart(2, '0')}</span>
                  <span className="buyerId">
                    {buyer.owner.slice(0, 5)}…{buyer.owner.slice(-4)}
                  </span>
                  <span className="deltaTag">
                    {shift
                      ? shift.up
                        ? 'Back to half'
                        : 'Fell below half'
                      : stats.largest === i && rows.length > 1
                        ? 'Largest buy total'
                        : ''}
                  </span>
                  <span className={'sizeBar ' + state}>
                    <span style={{ width: 100 * (fraction ?? 0) + '%' }} />
                  </span>
                  <b className={state}>{portion(row)}</b>
                  <ChevronDown size={16} />
                </button>
                <div className="amounts" id={'balance-' + i} hidden={!opened}>
                  <div>
                    <span>Before buys</span>
                    <b>{value(buyer.before)}</b>
                  </div>
                  <div>
                    <span>Added in sample</span>
                    <b>+{value(buyer.added)}</b>
                  </div>
                  {previous && (
                    <div>
                      <span>Previous balance</span>
                      <b>{value(previous.balances[i])}</b>
                    </div>
                  )}
                  <div>
                    <span>Checked balance</span>
                    <b>{value(current.balances[i])}</b>
                  </div>
                  <div className="buyerLinks">
                    <ID value={buyer.owner} label="Wallet" />
                    <ID value={buyer.account} label="Token account" />
                    {buys
                      .filter((b) => b.account === buyer.account)
                      .map((b) => (
                        <ID key={b.sig} value={b.sig} type="tx" label={'Buy at ' + clock(b.time)} />
                      ))}
                  </div>
                </div>
              </div>
            )
          })}
        </>
      )}
      <details className="evidenceBlock">
        <summary>
          How we counted <ChevronDown size={17} />
        </summary>
        <div className="explanation">
          <p>
            We look for {buys.length} settled buys ending about 15 minutes before the first check. If the
            feed is shorter, we use the available window. These buys took place from {when(buys[0].time)}{' '}
            to {when(anchor.time)} on{' '}
            <a href={poolLink(pool.address)} target="_blank" rel="noreferrer">
              {pool.venue} <ArrowUpRight size={12} />
            </a>
            .
          </p>
          <p>
            Each buyer is a signing wallet with one clear receiving account for this token. We add up its
            gains across the sample. Multiple buys can belong to the same buyer. One person can also
            control many wallets. We skip unclear buys and trades with no net gain to a signer. Dollar
            amounts are the sampled trades’ volume.
          </p>
          <p>
            If a buyer started at 20 and added 100, a balance of 70 or more counts. We cap each account at
            100% for the share of tokens left. That way one account buying more can’t offset another
            dropping to zero. A closed account counts as zero. Unverified balances stay unknown.
          </p>
          <p>
            We read these accounts together at finalized Solana slot{' '}
            <a href={'https://solscan.io/block/' + current.slot} target="_blank" rel="noreferrer">
              {current.slot}
            </a>
            . Two balance readings can’t show what happened in between. This small sample describes one
            pool.
          </p>
          {quote && stats.priceChange !== null && (
            <p>
              Price compares the last sampled buy at{' '}
              <ID value={anchor.sig} type="tx" label={price(anchor.price)} /> with a later trade at{' '}
              <ID value={quote.sig} type="tx" label={price(quote.price)} /> on {when(quote.time)}. The
              price can lag the balance check.
            </p>
          )}
          <p>
            Check links contain public data and last 30 days. Following and Inbox belong to this browser.
            We schedule balance checks at 5, 15 and 30 minutes, then 1, 2, 4, 8 and 24 hours after you
            save.
          </p>
          <Attribution terminal={item.source === 'GeckoTerminal'} />
        </div>
      </details>
      <details className="evidenceBlock">
        <summary>
          See all {buys.length} buys <ChevronDown size={17} />
        </summary>
        {buys.map((b) => (
          <div key={b.sig} className="quickTx">
            <ID value={b.sig} type="tx" label={clock(b.time) + ' UTC'} />
            <span>
              {b.outcome === 'unclear'
                ? 'Unverified'
                : b.outcome === 'pass'
                  ? 'No signer gain'
                  : 'Buyer ' + (item.buyers.findIndex((a) => a.account === b.account) + 1)}
            </span>
            <b>{money(b.usd)}</b>
          </div>
        ))}
      </details>
    </section>
  )
}
