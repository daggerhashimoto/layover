import { z } from 'zod'
import { POOL_RE, SIG_RE } from '../shared/types'
import type { Source, Pool, Print, Tape, Search } from '../shared/types'
import { now, Problem } from './common'
import type { Config } from './common'

export interface Store {
  get<T>(key: string): T | undefined
  put(key: string, value: unknown, ttl: number): void
}
const value = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((x) => {
    const n = Number(x)
    return Number.isFinite(n) ? n : 0
  })
const included = z
  .array(
    z.object({
      id: z.string(),
      attributes: z.object({ symbol: z.string().nullish(), name: z.string().nullish() }),
    }),
  )
  .default([])
const rel = z.object({ data: z.object({ id: z.string() }) })
const pool = z.object({
  attributes: z.object({
    address: z.string().regex(POOL_RE),
    name: z.string(),
    base_token_price_usd: value,
    price_change_percentage: z.object({ h24: value }),
    volume_usd: z.object({ h24: value }),
    reserve_in_usd: value,
    transactions: z.object({ h24: z.object({ buys: value, sells: value }) }),
  }),
  relationships: z.object({ base_token: rel, quote_token: rel, dex: rel }),
})
const trade = z.object({
  attributes: z.object({
    tx_hash: z.string().regex(SIG_RE),
    block_number: z.number().int(),
    block_timestamp: z.string(),
    kind: z.enum(['buy', 'sell']),
    volume_in_usd: value,
    from_token_address: z.string(),
    to_token_address: z.string(),
    price_to_in_usd: value,
    price_from_in_usd: value,
    is_anomalous: z.boolean().optional(),
  }),
})
const windowSchema = z.object({
  data: z.array(z.unknown()),
  meta: z.object({ next_cursor: z.string().nullish() }).optional(),
})
const include = 'include=base_token,quote_token,dex'
const poolPath = 'networks/solana/pools/'
const safeText = (s: string, n = 36) =>
  s
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .slice(0, n)
export function parsePools(data: unknown): Pool[] {
  const result = z.object({ data: z.union([z.array(z.unknown()), pool]), included }).safeParse(data)
  if (!result.success)
    throw new Problem(502, 'The market feed returned an unexpected pool. Try another pair.')
  const info = new Map(result.data.included.map((r) => [r.id, r.attributes]))
  const entries = Array.isArray(result.data.data) ? result.data.data : [result.data.data]
  return entries.flatMap((item) => {
    const parsed = pool.safeParse(item)
    if (!parsed.success) return []
    const { attributes: a, relationships: r } = parsed.data
    const mint = r.base_token.data.id.replace(/^solana_/, '')
    if (!POOL_RE.test(mint) || !r.base_token.data.id.startsWith('solana_')) return []
    const base = info.get(r.base_token.data.id),
      quote = info.get(r.quote_token.data.id)
    return [
      {
        address: a.address,
        mint,
        symbol: safeText(base?.symbol || a.name.split(' / ')[0] || 'Token', 20),
        name: safeText(base?.name || a.name, 60),
        quote: safeText(quote?.symbol || a.name.split(' / ')[1] || '—', 15),
        venue: safeText(info.get(r.dex.data.id)?.name || r.dex.data.id),
        price: a.base_token_price_usd,
        volume: a.volume_usd.h24,
        liquidity: a.reserve_in_usd,
        change: a.price_change_percentage.h24,
        buys: a.transactions.h24.buys,
        sells: a.transactions.h24.sells,
      },
    ]
  })
}

// The API is newest-first. Reverse ties too, and count a split transaction once.
export function parsePrints(data: unknown, p: Pool) {
  const window = windowSchema.safeParse(data)
  if (!window.success) throw new Problem(502, 'The pool tape is temporarily unavailable.')
  const unique = new Map<string, Print>()
  for (const raw of [...window.data.data].reverse()) {
    const row = trade.safeParse(raw)
    if (!row.success) continue
    const r = row.data.attributes
    if (r.is_anomalous) continue
    const buy = r.kind === 'buy'
    if ((buy ? r.to_token_address : r.from_token_address) !== p.mint) continue
    const price = buy ? r.price_to_in_usd : r.price_from_in_usd
    const time = Date.parse(r.block_timestamp) / 1000
    if (!(price > 0) || !Number.isSafeInteger(time)) continue
    const k = r.tx_hash + ':' + r.kind,
      prev = unique.get(k)
    unique.set(k, {
      sig: r.tx_hash,
      slot: r.block_number,
      time,
      price,
      side: r.kind,
      usd: r.volume_in_usd + (prev?.usd ?? 0),
    })
  }
  return {
    trades: [...unique.values()].sort((a, b) => a.slot - b.slot),
    clipped:
      window.data.meta?.next_cursor === undefined
        ? window.data.data.length >= 300
        : !!window.data.meta.next_cursor,
  }
}
export class Market {
  constructor(
    private cfg: Config,
    private cache: Store,
  ) {}
  private async request(path: string, proOnly = false): Promise<{ json: unknown; source: Source }> {
    const key = this.cfg.COINGECKO_API_KEY
    const sources: Source[] = key ? ['CoinGecko Pro', 'GeckoTerminal'] : ['GeckoTerminal']
    for (const source of sources) {
      const pro = source === 'CoinGecko Pro'
      if (!pro && proOnly) break
      if (pro) {
        // A public demo must not be able to exhaust the entire sponsor plan.
        // Reserve one upstream request before awaiting the fetch in this DO.
        const cap = Number(this.cfg.PRO_CALLS_PER_DAY ?? '1000')
        const counter = 'pro-requests:' + Math.floor(now() / 86400)
        const used = this.cache.get<number>(counter) ?? 0
        if (!Number.isSafeInteger(cap) || used >= cap) continue
        this.cache.put(counter, used + 1, 86400)
      }
      const root = pro
        ? 'https://pro-api.coingecko.com/api/v3/onchain/'
        : 'https://api.geckoterminal.com/api/v2/'
      try {
        const res = await fetch(root + path, {
          signal: AbortSignal.timeout(8500),
          redirect: 'manual',
          headers: pro ? { 'x-cg-pro-api-key': key! } : { Accept: 'application/json;version=20230302' },
        })
        if (res.ok) return { json: await res.json(), source }
        await res.body?.cancel()
        if (res.status === 404) throw new Problem(404, 'No matching Solana pool was found.')
        if (!pro && res.status === 429)
          throw new Problem(429, 'The market feed is busy. Retry in a minute.')
      } catch (err) {
        if (err instanceof Problem) throw err
      }
    }
    if (proOnly)
      throw new Problem(
        422,
        'Older trade windows require CoinGecko Pro range access. Try a recent trade.',
      )
    throw new Problem(503, 'The market feed is unavailable. Retry shortly or open a recorded move.')
  }
  async search(q = ''): Promise<Search> {
    const address = POOL_RE.test(q)
    const key = 'search:' + (address ? q : q.toLowerCase())
    const cached = this.cache.get<Search>(key)
    if (cached) return cached
    const path = q
      ? 'search/pools?network=solana&query=' + encodeURIComponent(q) + '&' + include
      : 'networks/solana/trending_pools?' + include
    const { json, source } = await this.request(path)
    let pools = parsePools(json)
    if (address) {
      pools = pools.filter((x) => x.mint === q || x.address === q)
      if (!pools.length) {
        try {
          pools = [await this.getPool(q)]
        } catch (e) {
          if (!(e instanceof Problem && e.status === 404)) throw e
        }
      }
    }
    const answer = { pools: pools.slice(0, 20), source }
    this.cache.put(key, answer, 60)
    return answer
  }
  async getPool(address: string): Promise<Pool> {
    if (!POOL_RE.test(address)) throw new Problem(400, 'Invalid Solana pool address.')
    const key = 'pool:' + address
    const cached = this.cache.get<Pool>(key)
    if (cached) return cached
    const { json } = await this.request(poolPath + address + '?' + include)
    const p = parsePools(json).find((x) => x.address === address)
    if (!p) throw new Problem(404, 'This pool is unavailable.')
    this.cache.put(key, p, 90)
    return p
  }
  async tape(address: string, until?: number): Promise<Tape> {
    if (!POOL_RE.test(address)) throw new Problem(400, 'Invalid pool.')
    const key = 'tape:' + address + ':' + (until ?? 'latest')
    const cached = this.cache.get<Tape>(key)
    if (cached) return cached
    if (
      until !== undefined &&
      (!Number.isSafeInteger(until) || until > now() || until < now() - 30 * 86400)
    )
      throw new Problem(400, 'Choose a moment in the last 30 days.')
    const end = until === undefined ? undefined : Math.min(now() - 1, until + 1)
    const route =
      poolPath +
      address +
      '/trades' +
      (end ? '/range?per_page=300&from=' + (end - 86400) + '&to=' + end : '')
    const [p, { json, source }] = await Promise.all([this.getPool(address), this.request(route, !!end)])
    const rows = parsePrints(json, p)
    const value = { ...rows, pool: p, source, fetched: now(), until }
    this.cache.put(key, value, end ? 600 : 25)
    return value
  }
  async range(p: Pool, from: number, to: number) {
    const key = 'range:' + p.address + ':' + from + ':' + to
    const cached = this.cache.get<Pick<Tape, 'trades' | 'clipped'>>(key)
    if (cached) return cached
    const { json } = await this.request(
      poolPath + p.address + '/trades/range?per_page=300&from=' + from + '&to=' + to,
      true,
    )
    const rows = parsePrints(json, p)
    this.cache.put(key, rows, 3600)
    return rows
  }
  async at(address: string, stamp: number, required = 0) {
    if (!Number.isSafeInteger(stamp) || stamp > now() || stamp < now() - 30 * 86400)
      throw new Problem(400, 'Choose a moment in the last 30 days.')
    const latest = await this.tape(address)
    const before = latest.trades.filter((t) => t.time <= stamp)
    if (!before.length || (latest.clipped && before.filter((t) => t.side === 'buy').length < required)) {
      if (this.cfg.COINGECKO_API_KEY) return { ...(await this.tape(address, stamp)), until: stamp }
      if (!before.length)
        throw new Problem(
          422,
          'This moment is outside the recent pool trades. Choose a more recent trade.',
        )
    }
    return latest
  }
}
