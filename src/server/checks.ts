import { CHECK_DAYS, CHECK_SIZE } from '../shared/check'
import type { Buyer, Check, Observation } from '../shared/check'
import type { Pool, Print, Tape } from '../shared/types'
import { Problem, mapLimit, now, token } from './common'
import type { Market, Store } from './market'
import { FINALITY_BUFFER } from './pipeline'
import { selectBuyer } from './solana'
import type { Rpc, Tx } from './solana'
import { recordedCheck } from './records'

// Prefer an actual buy from approximately 15 minutes ago. For young or
// fast pools, keep the oldest usable group on the available tape instead.
// The result always carries the real start/end times of its purchases.
export function chooseSample(tape: Tape, stamp: number) {
  const settled = tape.trades.filter(
    (t) => t.side === 'buy' && t.time <= stamp - FINALITY_BUFFER && t.time >= stamp - 86400,
  )
  if (settled.length < 5)
    throw new Problem(
      422,
      'Fewer than five settled buys in this pool today. Try another pool or check again later.',
    )
  const old = settled.filter((t) => t.time <= stamp - 900)
  const at =
    old.length >= CHECK_SIZE || (old.length >= 5 && settled.length < CHECK_SIZE)
      ? old.at(-1)!
      : settled[Math.min(settled.length, CHECK_SIZE) - 1]
  const through = settled.filter((t) => t.slot <= at.slot)
  return through.slice(through.length >= CHECK_SIZE ? -CHECK_SIZE : -5)
}

// Deduplicate repeated buys by signer. Inconsistent recipients, changed
// ownership or ambiguous first-slot ordering cannot establish a baseline.
export function groupBuys(pool: Pool, sampled: Print[], transactions: (Tx | null)[]) {
  const buys = sampled.map((t, i) => selectBuyer(transactions[i], pool, t))
  const byOwner = new Map<string, number[]>()
  const owners = new Map<string, Set<string>>()
  for (const [i, b] of buys.entries()) {
    if (!b.owner || !b.account) continue
    const credits = byOwner.get(b.owner) ?? []
    credits.push(i)
    byOwner.set(b.owner, credits)
    const set = owners.get(b.account) ?? new Set<string>()
    set.add(b.owner)
    owners.set(b.account, set)
  }
  const buyers: Buyer[] = []
  for (const [owner, indices] of byOwner) {
    const first = indices[0],
      account = buys[first].account!
    const balance = transactions[first]!.balances[account]
    if (
      owners.get(account)!.size !== 1 ||
      indices.some(
        (i) =>
          buys[i].account !== account || transactions[i]!.balances[account].decimals !== balance.decimals,
      ) ||
      (indices.length > 1 && buys[first].slot === buys[indices[1]].slot)
    ) {
      for (const i of indices) buys[i] = { ...sampled[i], outcome: 'unclear' }
      continue
    }
    const added = indices.reduce((n, i) => n + BigInt(buys[i].gain!), 0n)
    buyers.push({
      account,
      owner,
      before: balance.pre,
      added: added.toString(),
      decimals: balance.decimals,
    })
  }
  return { buys, buyers }
}

type Cache = Store & { limit(name: string, max: number, seconds: number): void }
type Markets = Pick<Market, 'tape' | 'at'>
type Reads = Pick<Rpc, 'transaction' | 'balances'>

export class Checks {
  private active = new Map<string, Promise<Check>>()
  constructor(
    private cache: Cache,
    private market: Markets,
    private rpc: Reads,
    private pro: boolean,
  ) {}
  get(id: string) {
    const saved = recordedCheck(id) ?? this.cache.get<Check>('check:' + id)
    if (!saved) throw new Problem(404, 'This check expired or could not be found. Start a new one.')
    return saved
  }
  run(pool: string, user: string | null, previous?: Check) {
    if (user !== null) this.cache.limit('buyer-check:' + user, 15, 300)
    const key = previous ? (user === null ? 'scheduled:' : 'again:') + previous.id : 'recent:' + pool
    const shared = this.active.get(key)
    if (shared) return shared
    const cached = this.cache.get<string>(key)
    if (cached) {
      const reused = this.get(cached)
      if (user !== null || reused.current.at === now()) return Promise.resolve(reused)
    }
    if (user !== null) this.cache.limit('buyer-checks', 60, 300)
    if (this.active.size >= 5)
      throw new Problem(429, 'Several checks are in progress. Please try again shortly.')
    const task = this.build(pool, previous)
      .then((check) => {
        this.cache.put('check:' + check.id, check, CHECK_DAYS * 86400)
        this.cache.put(key, check.id, 25)
        return check
      })
      .finally(() => this.active.delete(key))
    this.active.set(key, task)
    return task
  }
  private async sample(latest: Tape) {
    const stamp = now()
    let tape = latest
    if (
      this.pro &&
      latest.clipped &&
      latest.trades.filter((t) => t.side === 'buy' && t.time <= stamp - 900).length < CHECK_SIZE
    ) {
      try {
        const archive = await this.market.at(latest.pool.address, stamp - 900, CHECK_SIZE)
        if (
          archive.pool.mint === latest.pool.mint &&
          archive.trades.filter(
            (t) => t.side === 'buy' && t.time <= stamp - 900 && t.time >= stamp - 86400,
          ).length >= CHECK_SIZE
        )
          tape = archive
      } catch (e) {
        if (!(e instanceof Problem)) throw e
        // The public feed may still cover a more recent group.
      }
    }
    const sampled = chooseSample(tape, stamp)
    const transactions = await mapLimit(sampled, 2, async (t) => {
      const key = 'tx:' + t.sig
      const cached = this.cache.get<Tx | null>(key)
      if (cached !== undefined) return cached
      const tx = await this.rpc.transaction(t.sig)
      this.cache.put(key, tx, tx ? 2 * 86400 : 90)
      return tx
    })
    const { buys, buyers } = groupBuys(tape.pool, sampled, transactions)
    return { buys, buyers, source: tape.source }
  }
  private async build(address: string, previous?: Check): Promise<Check> {
    // Once the list is fixed, a missing market quote must not prevent a
    // balance check. Never use an old price as if it were current.
    const tape = await this.market.tape(address).catch((error: unknown): Tape => {
      if (!previous || !(error instanceof Problem)) throw error
      return { pool: previous.pool, source: previous.source, trades: [], clipped: false, fetched: now() }
    })
    if (tape.pool.address !== address || (previous && previous.pool.mint !== tape.pool.mint))
      throw new Problem(409, 'The pool changed. Start a new check.')
    const { buys, buyers, source } = previous ?? (await this.sample(tape))
    if (!buyers.length && buys.some((b) => b.outcome === 'unclear'))
      throw new Problem(
        503,
        'We could not verify the receiving accounts. Try again or choose a different pool.',
      )
    const minSlot = Math.max(buys.at(-1)!.slot, previous?.current.slot ?? 0)
    const result = buyers.length
      ? await this.rpc.balances(buyers, tape.pool.mint, minSlot)
      : { slot: minSlot, balances: [] }
    const quote =
      tape.trades.findLast((t) => t.slot <= result.slot && t.slot >= buys.at(-1)!.slot) ?? null
    const current: Observation = { ...result, at: now(), quote }
    const id = token(12)
    return {
      id,
      group: previous?.group ?? id,
      pool: tape.pool,
      source,
      buys,
      buyers,
      current,
      previous: previous?.current,
    }
  }
}
