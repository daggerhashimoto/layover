import type { Move, Print, Tape } from '../shared/types'
import { LATER_LIMIT } from '../shared/types'

// Observations can be minutes apart. Preserve the first later buys while
// they are still on the rolling 300-trade feed. Nothing in this buffer is
// exposed until the corresponding checkpoint has actually been verified.
export type Capture = {
  buys: Print[]
  throughSlot: number
  throughTime: number
  gapAt: number | null
  sampled: number
}
export function capture(m: Move, t: Tape, prev?: Capture): Capture {
  const start: Capture = prev ?? {
    buys: m.later,
    throughSlot: m.later.at(-1)?.slot ?? m.slot,
    throughTime: m.at + (m.points.at(-1)?.elapsed ?? 0),
    gapAt: m.gap ? m.at : null,
    sampled: m.at,
  }
  if (start.buys.length > LATER_LIMIT) return start
  const newest = t.trades.at(-1)
  const first = t.trades[0]
  const archived = t.coveredFrom !== undefined && t.coveredTo !== undefined
  if (!first || !newest || newest.slot < start.throughSlot)
    return {
      ...start,
      sampled: t.fetched,
      throughTime: archived ? Math.max(start.throughTime, t.coveredTo!) : start.throughTime,
    }
  const hole =
    first.slot > start.throughSlot &&
    first.time > start.throughTime &&
    !archived &&
    (t.clipped || t.fetched - start.throughTime >= 86400)
  const seen = new Set(start.buys.map((x) => x.sig))
  const next = t.trades.filter((x) => x.side === 'buy' && x.slot > start.throughSlot && !seen.has(x.sig))
  return {
    buys: start.buys.concat(next).slice(0, LATER_LIMIT + 1),
    throughSlot: newest.slot,
    throughTime: Math.max(newest.time, start.throughTime, t.coveredTo ?? 0),
    gapAt: start.gapAt ?? (hole ? start.throughTime : null),
    sampled: t.fetched,
  }
}
export function captureAt(m: Move, c?: Capture) {
  if (!c || c.gapAt !== null || c.buys.length > LATER_LIMIT || m.at + 86400 <= c.sampled) return null
  // If volume is slow, a checkpoint alone is sufficient. During the
  // initial discovery period, sample before a busy pool rolls over.
  return c.sampled < m.at + 1200 ? c.sampled + 60 : null
}
