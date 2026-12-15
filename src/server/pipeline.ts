import { capture } from './capture'
import { CLOCK, LATER_LIMIT } from '../shared/types'
import type { Account, Buy, CreateInput, Move, Print, Step, Tape } from '../shared/types'
import { Problem, now } from './common'
import type { Call, History, Tx } from './solana'
import { selectBuyer, step } from './solana'

export const FINALITY_BUFFER = 60
const lag = (stamp: number, at: number) => CLOCK.filter((t) => t <= stamp - FINALITY_BUFFER - at)
export const lastDue = (stamp: number, at: number) => lag(stamp, at).at(-1) ?? 0

export function pin(id: string, tape: Tape, input: CreateInput, stamp = now()): Move {
  const { pool, trades } = tape
  const chosen = trades.find((t) => t.sig === input.sig && t.time === input.time)
  if (!chosen || pool.address !== input.pool)
    throw new Problem(409, 'The chosen trade has left this feed. Reload the pool or pick another moment.')
  if (chosen.time > stamp - FINALITY_BUFFER)
    throw new Problem(409, 'This trade is settling. Choose an earlier moment or retry in a minute.')
  const through = trades.filter((t) => t.slot <= chosen.slot)
  const anchor = through.at(-1)!
  const sample = through.filter((t) => t.side === 'buy').slice(-input.size)
  if (sample.length < input.size)
    throw new Problem(422, 'Too few earlier buys. Choose a smaller group or a later trade.')
  const consecutive = through.slice(-input.size).every((r) => r.side === 'buy')
  return {
    id,
    pool,
    at: anchor.time,
    slot: anchor.slot,
    price: anchor.price,
    source: tape.source,
    anchorSig: anchor.sig,
    sample: input.size,
    original: sample.map((x) => ({ ...x, outcome: 'pending' })),
    later: [],
    accounts: [],
    points: [],
    decimals: 0,
    stamp,
    recorded: false,
    saturated: false,
    gap: false,
    consecutive,
  }
}

export function prepare(move: Move, tape: Tape, stamp = now(), buffer = capture(move, tape)): Move {
  if (tape.pool.address !== move.pool.address || tape.pool.mint !== move.pool.mint)
    throw new Problem(409, 'Pool identity changed.')
  const points = move.points.slice()
  const elapsed = lag(stamp, move.at)
  const end = move.at + (elapsed.at(-1) ?? 0)
  const prior = move.at + (points.at(-1)?.elapsed ?? 0)
  const through = tape.trades.filter((t) => t.slot > move.slot && t.time <= end)
  // Preserve the first observed window. A missing page can never become
  // evidence of no arrivals. Existing prices & group membership stay fixed.
  const archived = (tape.coveredFrom ?? Infinity) <= prior && (tape.coveredTo ?? 0) >= end
  const gap =
    move.gap ||
    (end > prior && ((!tape.trades.length && !archived) || (buffer.gapAt !== null && end > buffer.gapAt)))
  const oldSigs = new Set(move.later.map((x) => x.sig))
  const arrivals = buffer.buys.filter(
    (x) => x.time <= end && (prior === move.at ? end > prior : x.time > prior) && !oldSigs.has(x.sig),
  )
  const later = move.later.concat(arrivals.map((x): Buy => ({ ...x, outcome: 'pending' })))
  for (const seconds of elapsed) {
    if (points.some((p) => p.elapsed === seconds)) continue
    const latest = seconds > 0 ? through.findLast((row) => row.time <= move.at + seconds) : undefined
    const prev = points.at(-1)
    points.push({
      elapsed: seconds,
      price: latest?.price ?? prev?.price ?? move.price,
      priceTime: latest?.time ?? prev?.priceTime ?? move.at,
      priceSig: latest?.sig ?? prev?.priceSig ?? move.anchorSig,
      gap: seconds > 0 && (gap || (!latest && tape.clipped && tape.trades[0]?.time > move.at + seconds)),
    })
  }
  if (!points.length) throw new Problem(409, 'Wait for the alert transaction to finalize.')
  return {
    ...move,
    points,
    stamp,
    gap,
    later: later.slice(0, LATER_LIMIT),
    saturated: move.saturated || later.length > LATER_LIMIT,
  }
}

type Group = { account: string; owner: string; group: Account['group']; credits: Buy[] }
function groups(original: Buy[], later: Buy[]): Group[] {
  const rows = new Map<string, Group>()
  const seen = new Map<string, string>()
  // A signer with several credited accounts cannot be treated as several buyers.
  for (const side of [original, later])
    for (const b of side) {
      if (!b.owner || !b.account) continue
      const key = seen.get(b.owner)
      if ((key && key !== b.account) || (rows.has(b.account) && rows.get(b.account)!.owner !== b.owner)) {
        b.outcome = 'unclear'
        delete b.account
        delete b.owner
        delete b.gain
        continue
      }
      seen.set(b.owner, b.account)
      const item = rows.get(b.account) ?? {
        account: b.account,
        owner: b.owner,
        group: side === original ? 'original' : 'later',
        credits: [] as Buy[],
      }
      item.credits.push(b)
      rows.set(b.account, item)
    }
  return Array.from(rows.values())
}

export type Lookups = {
  tx: (sig: string) => Tx | null | undefined
  history: (account: string) => History | undefined
}
export type Pending = {
  calls: Call[]
  phase: 'Reading buy transactions' | 'Finding account activity' | 'Checking balances'
}
const needs = (kind: Call['kind'], keys: string[], phase: Pending['phase']): Pending => ({
  calls: [...new Set(keys)].map((key) => ({ kind, key })),
  phase,
})
const asPrint = (r: Buy): Print => ({
  sig: r.sig,
  slot: r.slot,
  time: r.time,
  side: r.side,
  price: r.price,
  usd: r.usd,
})

// An RPC can return two writes in the same slot in index order instead of
// execution order. Accept a unique chain of pre/post balances, otherwise mark
// the checkpoint unknown. A group of indistinguishable no-ops is harmless.
function ordered(tied: Step[], prev?: string): Step[] | null {
  if (tied.length <= 1) return tied
  if (tied.every((q) => q.pre === q.post && q.pre === tied[0].pre)) return tied
  if (tied.length > 6) return null
  const matches: Step[][] = []
  function visit(prefix: Step[], rest: Step[]) {
    if (matches.length > 1) return
    if (!rest.length) {
      matches.push(prefix)
      return
    }
    const latest = prefix.at(-1)?.post ?? prev
    for (const x of rest)
      if (latest === undefined || x.pre === latest)
        visit(
          prefix.concat(x),
          rest.filter((y) => y !== x),
        )
  }
  visit([], tied)
  return matches.length === 1 ? matches[0] : null
}

function plan(move: Move, g: Group, history: History) {
  const entries = history.entries
    .filter((x) => (g.group === 'later' ? x.slot > move.slot : x.slot >= g.credits[0].slot))
    .sort((a, b) => a.slot - b.slot)
  const wanted = new Set(g.credits.map((x) => x.slot))
  if (entries.length) wanted.add(entries[0].slot)
  const slots = move.points.map((p) => {
    const last = entries.findLast((x) =>
      p.elapsed === 0 ? x.slot <= move.slot : (x.blockTime ?? Infinity) <= move.at + p.elapsed,
    )
    if (last) wanted.add(last.slot)
    return last?.slot
  })
  if (entries.length <= 8) for (const x of entries) wanted.add(x.slot)
  const chosen = entries.filter((x) => wanted.has(x.slot))
  const broken =
    history.clipped ||
    entries.some((x) => x.blockTime === null) ||
    !g.credits.every((b) => entries.some((e) => e.signature === b.sig)) ||
    chosen.length > 64
  return { g, slots, chosen, sparse: entries.length !== chosen.length, broken }
}

function trace(move: Move, p: ReturnType<typeof plan>, read: Lookups, previous: Move | undefined) {
  const { g, slots, chosen, sparse, broken } = p
  const prior = previous?.accounts.find((q) => q.account === g.account)
  const oldThrough = previous?.points.at(-1)?.elapsed ?? -1
  const first = g.credits[0]
  const steps: Step[] = []
  const seen = new Map<number, Step[]>()
  if (!broken)
    for (const slot of new Set(chosen.map((r) => r.slot))) {
      const tied = chosen
        .filter((x) => x.slot === slot)
        .map((r) => {
          const tx = read.tx(r.signature)
          return tx && tx.slot === slot && tx.time === r.blockTime
            ? step(tx, g.account, g.owner, move.pool.mint)
            : null
        })
      if (tied.some((x) => x === null)) continue
      const sorted = ordered(tied as Step[], sparse ? undefined : steps.at(-1)?.post)
      if (!sorted) continue
      seen.set(slot, sorted)
      steps.push(...sorted)
    }
  const initial =
    g.group === 'original' ? steps.find((s) => g.credits.some((c) => c.sig === s.sig)) : steps[0]
  const firstValid = initial && initial.slot === chosen[0]?.slot
  const start = prior?.start ?? (firstValid ? initial.pre : '0')
  const missing = prior?.missing.slice() ?? []
  for (const [i, pt] of move.points.entries()) {
    if (pt.elapsed <= oldThrough || move.at + pt.elapsed < first.time) continue
    const s = slots[i]
    if ((!firstValid && !prior) || prior?.baselineUnknown || s === undefined || !seen.has(s))
      missing.push(pt.elapsed)
  }
  const preserved = prior?.steps ?? []
  const boundary = move.at + oldThrough
  const next = steps.filter((x) => !prior || (oldThrough === 0 ? x.slot > move.slot : x.time > boundary))
  const a: Account = {
    owner: g.owner,
    account: g.account,
    start,
    entry: first.time,
    first: first.sig,
    group: g.group,
    steps: preserved.concat(next),
    missing,
    sparse: sparse || !!prior?.sparse,
    baselineUnknown: prior?.baselineUnknown ?? (!prior && !firstValid),
  }
  return a
}

// This pure dependency planner is resumed after each bounded group of RPC
// reads. A retry uses persisted facts, never a newly selected market moment.
export function resolve(seed: Move, read: Lookups, previous?: Move): Pending | Move {
  const buys = seed.original.concat(seed.later)
  const newBuys = buys.filter((b) => b.outcome === 'pending')
  const absent = newBuys.filter((b) => read.tx(b.sig) === undefined)
  if (absent.length)
    return needs(
      'tx',
      absent.map((b) => b.sig),
      'Reading buy transactions',
    )
  function credit(b: Buy) {
    return b.outcome === 'pending' ? selectBuyer(read.tx(b.sig) ?? null, seed.pool, asPrint(b)) : { ...b }
  }
  const original = seed.original.map(credit),
    later = seed.later.map(credit)
  const owners = groups(original, later)
  const unknown = owners.filter((g) => !read.history(g.account))
  if (unknown.length)
    return needs(
      'history',
      unknown.map((g) => g.account),
      'Finding account activity',
    )
  const plans = owners.map((g) => plan(seed, g, read.history(g.account)!))
  const missing = plans.flatMap((p) =>
    p.broken ? [] : p.chosen.map((e) => e.signature).filter((sig) => read.tx(sig) === undefined),
  )
  if (missing.length) return needs('tx', missing, 'Checking balances')
  const accounts = plans.map((p) => trace(seed, p, read, previous))
  const first = owners[0]
  const decoded = first ? read.tx(first.credits[0].sig)?.balances[first.account] : undefined
  const decimals = decoded?.decimals ?? previous?.decimals ?? 0
  return { ...seed, original, later, accounts, decimals }
}
