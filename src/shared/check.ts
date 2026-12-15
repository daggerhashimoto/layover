import type { Buy, Pool, Print, Source } from './types'
import { relative } from './analysis'

// A quick check follows the exact token accounts credited by the sampled buys.
// Its denominator is fixed even if an account's current balance is unreadable.
export type Buyer = {
  account: string
  owner: string
  before: string
  added: string
  decimals: number
}
export type Observation = {
  at: number
  slot: number
  balances: (string | null)[]
  quote: Print | null
}
export type Check = {
  id: string
  group: string
  pool: Pool
  source: Source
  buys: Buy[]
  buyers: Buyer[]
  current: Observation
  previous?: Observation
}
export type Holding = {
  buyer: Buyer
  fraction: number | null
  state: 'half' | 'less' | 'out' | 'unknown'
}
export const CHECK_ID = /^[a-f0-9]{24}$/
export const CHECK_DAYS = 30
export const CHECK_SIZE = 10
// Three actual readings of the same accounts. The last one triggered the
// inbox event after the two changes were seen again at fifteen minutes.
export const EXAMPLE_FIRST = '9935df3d76b2cc7cdc75d1ca'
export const EXAMPLE_SECOND = 'd0c52196d147d1dfc5e0c7ab'
export const EXAMPLE_CONFIRMED = '2fabe7b80c95c09c0ebeeb3c'
export const isExample = (id: string) =>
  id === EXAMPLE_FIRST || id === EXAMPLE_SECOND || id === EXAMPLE_CONFIRMED

export function bestPool(pools: Pool[], address: string) {
  return (
    pools.find((p) => p.address === address) ??
    pools.filter((p) => p.mint === address).sort((a, b) => b.liquidity - a.liquidity)[0]
  )
}

export function holding(buyer: Buyer, amount: string | null): Holding {
  if (amount === null) return { buyer, fraction: null, state: 'unknown' }
  const delta = BigInt(amount) - BigInt(buyer.before)
  const credit = BigInt(buyer.added)
  // Compare raw units. Even a one-unit difference at 50% matters.
  const state = delta <= 0n ? 'out' : delta * 2n >= credit ? 'half' : 'less'
  const fraction = Math.max(0, Math.min(1, Number(delta) / Number(credit)))
  return { buyer, fraction, state }
}

function read(buyers: Buyer[], observation: Observation) {
  return buyers.map((buyer, i) => holding(buyer, observation.balances[i] ?? null))
}

export function summarize(check: Check) {
  const rows = read(check.buyers, check.current)
  const prior = check.previous && read(check.buyers, check.previous)
  const kept = rows.filter((r) => r.state === 'half').length
  const unknown = rows.filter((r) => r.state === 'unknown').length
  const changes = rows.flatMap((r, i) => {
    const earlier = prior?.[i]
    if (!earlier || r.state === 'unknown' || earlier.state === 'unknown') return []
    if ((earlier.state === 'half') === (r.state === 'half')) return []
    return [{ buyer: r.buyer, up: r.state === 'half' }]
  })
  const recovered = changes.filter((x) => x.up).length
  const fell = changes.length - recovered
  const comparable = prior?.filter((r, i) => r.state !== 'unknown' && rows[i].state !== 'unknown').length
  const total = rows.length
  const uncertain = check.buys.filter((b) => b.outcome === 'unclear').length
  const pass = check.buys.filter((b) => b.outcome === 'pass').length
  const anchor = check.buys.at(-1)!
  const quote = check.current.quote
  const priceChange = quote && quote.slot > anchor.slot ? relative(quote.price, anchor.price) : null
  // A wallet that added to its balance cannot cover someone else's reduction.
  const size = (b: Buyer) => Number(b.added) / 10 ** b.decimals
  function coverage(sample: Holding[]) {
    const sum = sample.reduce((n, r) => n + size(r.buyer), 0)
    const covered = sample.reduce((n, r) => n + size(r.buyer) * (r.fraction ?? 0), 0)
    return sum && !sample.some((r) => r.fraction === null) ? covered / sum : null
  }
  const largest = rows.reduce((best, row, i) => (size(row.buyer) > size(rows[best].buyer) ? i : best), 0)
  const share = coverage(rows)
  const withoutLargest = (r: Holding[]) => coverage(r.filter((_, i) => i !== largest))
  const rest = unknown ? null : withoutLargest(rows)
  const priorShare = prior ? coverage(prior) : null
  const priorRest = prior && priorShare !== null ? withoutLargest(prior) : null
  const sameCount = fell > 0 && fell === recovered && comparable === total
  const dollars = rows.map((r) =>
    check.buys.reduce((n, b) => n + (b.account === r.buyer.account ? b.usd : 0), 0),
  )
  return {
    rows,
    prior,
    sameCount,
    changes,
    recovered,
    fell,
    comparable,
    total,
    kept,
    unknown,
    uncertain,
    pass,
    anchor,
    priceChange,
    share,
    rest,
    priorShare,
    priorRest,
    largest,
    dollars,
  }
}
export const rate = (f: number) =>
  f === 0 ? '0%' : f === 1 ? '100%' : f < 0.01 ? '<1%' : f > 0.99 ? '>99%' : Math.round(f * 100) + '%'

export function sizeChange(s: Pick<Summary, 'priorShare' | 'share'>) {
  if (s.priorShare === null || s.share === null || rate(s.priorShare) === rate(s.share)) return ''
  return rate(s.priorShare) + ' → ' + rate(s.share)
}

export function checkBrief(item: Check) {
  const s = summarize(item)
  if (!s.total) return 'No verified buyer accounts in this sample.'
  return [
    item.pool.symbol +
      ' · ' +
      s.kept +
      ' of ' +
      s.total +
      ' buyers held at least half of what they added.',
    s.unknown ? s.unknown + ' unknown.' : '',
    s.uncertain ? s.uncertain + ' unverified buys excluded.' : '',
    s.sameCount ? 'Same count, different buyers.' : '',
    s.changes.length ? changesText({ ...s, comparable: s.comparable ?? 0 }) : '',
    s.share !== null ? 'Original buy size left ' + (sizeChange(s) || rate(s.share)) + '.' : '',
    'Checked ' + new Date(item.current.at * 1000).toUTCString() + '.',
  ]
    .filter(Boolean)
    .join(' ')
}
export type Summary = ReturnType<typeof summarize>
export const checkPath = (id: string) => '/check/' + id
export type Moment = { id: string; at: number; kept: number; unknown: number }
export type Tracked = {
  group: string
  first: string
  latest: string
  mint: string
  symbol: string
  at: number
  started: number
  due: number | null
  delayed: boolean
  moments: Moment[]
  label?: string
  incomplete: boolean
  priorShare: number | null
  share: number | null
  total: number
  kept: number
  unknown: number
  fell: number
  recovered: number
  comparable: number
}

export function changesText(r: Pick<Tracked, 'fell' | 'recovered' | 'comparable' | 'total'>) {
  if (!r.comparable) return 'No balances to compare yet.'
  const result = [
    r.fell ? r.fell + ' fell below half' : '',
    r.recovered ? r.recovered + ' reached half again' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (result) return result + '.'
  return r.comparable === r.total
    ? 'The same buyers are at half or more.'
    : 'No change among the accounts we could compare.'
}
