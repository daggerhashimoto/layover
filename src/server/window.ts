import { CLOCK, LATER_LIMIT } from '../shared/types'
import type { Move, Print, Tape } from '../shared/types'
import { Problem } from './common'
import { lastDue } from './pipeline'

type RangeReader = (from: number, to: number) => Promise<Pick<Tape, 'trades' | 'clipped'>>

// The range used to choose an old trade ends at the alert itself. Rebuild
// what followed from separate inclusive ranges. Once the arrival sample
// is full, only the last trade at each subsequent checkpoint is needed.
export async function observations(m: Move, tape: Tape, stamp: number, read: RangeReader): Promise<Tape> {
  const prior = m.points.at(-1)?.elapsed ?? 0
  const end = lastDue(stamp, m.at)
  if (tape.pool.address !== m.pool.address || tape.pool.mint !== m.pool.mint)
    throw new Problem(409, 'Pool identity changed.')
  const trades: Print[] = []
  const buyers = new Set(m.later.map((t) => t.sig))
  let requests = 0
  async function add(from: number, to: number): Promise<void> {
    if (++requests > 18)
      throw new Problem(422, 'This historical pool is too busy to verify. Choose a more recent moment.')
    const page = await read(from, to)
    const eligible = page.trades.filter((t) => t.slot > m.slot && t.time >= from && t.time <= to)
    if (page.clipped && buyers.size <= LATER_LIMIT && !m.saturated) {
      if (from === to)
        throw new Problem(422, 'A single second overflowed the trade window. Choose a quieter moment.')
      const mid = Math.floor((from + to) / 2)
      await add(from, mid)
      if (buyers.size <= LATER_LIMIT) await add(mid + 1, to)
      else if (eligible.length && eligible.at(-1)!.time > mid) trades.push(eligible.at(-1)!)
      return
    }
    if (page.clipped && !eligible.length)
      throw new Problem(422, 'No usable price at this checkpoint. Try another pool.')
    for (const t of eligible) {
      if (!m.saturated && buyers.size <= LATER_LIMIT && t.side === 'buy' && !buyers.has(t.sig)) {
        buyers.add(t.sig)
        trades.push(t)
      } else if (t === eligible.at(-1)) trades.push(t)
    }
  }
  let from = m.at + prior + (prior ? 1 : 0)
  for (const offset of CLOCK) {
    if (offset <= prior || offset > end) continue
    await add(from, m.at + offset)
    from = m.at + offset + 1
  }
  return {
    pool: m.pool,
    trades,
    source: 'CoinGecko Pro',
    fetched: stamp,
    clipped: false,
    coveredFrom: m.at + prior,
    coveredTo: m.at + end,
  }
}
