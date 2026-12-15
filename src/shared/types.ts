// Times in seconds since the Unix epoch. Token quantities are decimal strings
// in atomic units. Only convert the *difference* to floating point for display.
export const CLOCK = [0, 300, 600, 900, 1200, 1800, 3600, 7200, 14400, 28800, 86400] as const
export const LATER_LIMIT = 32
export const BUY_COUNTS = [5, 10, 13, 20] as const
export const POOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
export const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/
export const ID_RE = /^(santa|trump|penguin|[a-f0-9]{24})$/
export type Source = 'CoinGecko Pro' | 'GeckoTerminal'
export type Pool = {
  address: string
  mint: string
  symbol: string
  quote: string
  venue: string
  name: string
  price: number
  volume: number
  liquidity: number
  change: number
  buys: number
  sells: number
}
export type Print = {
  sig: string
  slot: number
  time: number
  side: 'buy' | 'sell'
  price: number
  usd: number
}
export type Tape = {
  pool: Pool
  trades: Print[]
  source: Source
  fetched: number
  clipped: boolean
  until?: number
  coveredFrom?: number
  coveredTo?: number
}
export type Outcome = 'credit' | 'route' | 'pass' | 'unclear' | 'pending'
export type Buy = Print & { outcome: Outcome; account?: string; owner?: string; gain?: string }
export type Step = { time: number; slot: number; sig: string; pre: string; post: string }
export type Account = {
  account: string
  owner: string
  start: string
  // The first buy that qualifies this signer. Later entrants use the alert balance.
  entry: number
  first: string
  group: 'original' | 'later'
  steps: Step[]
  // End of each checkpoint that cannot be reconstructed with certainty.
  missing: number[]
  sparse: boolean
  baselineUnknown?: boolean
}
export type Point = { elapsed: number; price: number; priceTime: number; priceSig: string; gap: boolean }
export type Move = {
  id: string
  pool: Pool
  at: number
  slot: number
  decimals: number
  source: Source
  sample: number // number of original buy transactions requested
  anchorSig: string
  recorded: boolean
  stamp: number
  original: Buy[]
  later: Buy[]
  accounts: Account[]
  points: Point[]
  saturated: boolean
  gap: boolean
  price: number
  consecutive: boolean
}
export type WatchType = 'change' | 'arrival' | 'departure'
export type Preferences = { min: number; mode: WatchType; sourceLabel?: string }
export type Comparison =
  'waiting' | 'incomplete' | 'small' | { original: number; retained: number; later: number }
export type Watch = Preferences & {
  id: string
  mint?: string
  symbol: string
  quote: string
  venue: string
  at: number
  recorded: boolean
  followed: number
  elapsed: number
  original: number
  retained: number
  joined: number
  partial: boolean
  priceChange: number | null
  next: number | null
  delayed: boolean
  comparison?: Comparison
  sample?: number
}
export type Message = {
  key: string
  id: string
  mint?: string
  symbol: string
  time: number
  elapsed: number
  title: string
  text: string
  read: boolean
  kind: 'arrival' | 'departure' | 'concentration' | 'shift' | 'recap'
  checkId?: string
  min: number
}
export type DeskData = {
  tracking?: import('./check').Tracked[]
  watches: Watch[]
  pending?: Progress[]
  messages: Message[]
  telegram: { enabled: boolean; linked: boolean; bot?: string; failed?: boolean }
}
export type Search = { pools: Pool[]; source: Source; txTime?: number; txSig?: string }
export type CreateInput = { pool: string; sig: string; size: number; time: number }
export type LinkResult = { link: string; expires: number }
export type Reply = { move: Move; next: number | null; delayed: boolean }
export const short = (s: string, n = 5) => s.slice(0, n) + '…' + s.slice(-4)
export const duration = (n: number) =>
  n === 0 ? 'At alert' : '+' + (n >= 3600 ? n / 3600 + 'h' : n / 60 + 'm')
export const defaultPrefs: Preferences = { mode: 'change', min: 0 }
export type Progress = {
  id: string
  phase: string
  checks: number
  pending: number
  failed: boolean
  reason?: string
  retryAt?: number | null
  mint?: string
  symbol?: string
  at?: number
  sample?: number
}
export type Result = Reply | { job: Progress }
