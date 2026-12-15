import { duration } from './types'
import type { Account, Comparison, Message, Move, Preferences, Step } from './types'

export function lastStep(account: Account, at: number): Step | undefined {
  return account.steps.findLast((s) => s.time <= at)
}
export function difference(account: Account, at: number, decimals: number, throughSlot?: number) {
  const step =
    throughSlot === undefined
      ? lastStep(account, at)
      : account.steps.findLast((s) => s.slot <= throughSlot)
  if (!step) return 0
  return Number(BigInt(step.post) - BigInt(account.start)) / 10 ** decimals
}
export const pct = (n: number | null) =>
  n === null ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1) + '%'
export function relative(end: number, start: number) {
  return start > 0 && Number.isFinite(end / start) ? (end / start - 1) * 100 : null
}
export function view(move: Move, elapsed: number, min = 0) {
  const point = move.points.findLast((p) => p.elapsed <= elapsed) ?? move.points[0]
  const when = move.at + point.elapsed
  const accounts = move.accounts.filter(
    (a) => a.entry <= when && (point.elapsed > 0 || a.group === 'original'),
  )
  const eligible = (n: number) => n > 0 && n * move.price >= min
  const atStart = (a: Account) => difference(a, move.at, move.decimals, move.slot)
  const now = (a: Account) => difference(a, when, move.decimals, point.elapsed ? undefined : move.slot)
  const known = (a: Account) => !a.missing.includes(point.elapsed)
  const first = accounts.filter(
    (a) => a.group === 'original' && !a.missing.includes(0) && eligible(atStart(a)),
  )
  const kept = first.filter((a) => known(a) && eligible(now(a)))
  const history = (a: Account) =>
    move.points
      .filter((p) => p.elapsed <= point.elapsed)
      .map((p) => {
        const time = move.at + p.elapsed
        const stage =
          time < a.entry || (p.elapsed === 0 && a.group === 'later')
            ? 'before'
            : p.gap || a.missing.includes(p.elapsed) || a.baselineUnknown
              ? 'unknown'
              : eligible(difference(a, time, move.decimals, p.elapsed === 0 ? move.slot : undefined))
                ? 'above'
                : 'below'
        return { elapsed: p.elapsed, stage }
      })
  const returned = kept.filter((a) => history(a).some((s) => s.stage === 'below'))
  const left = first.filter((a) => known(a) && !eligible(now(a)))
  const joined = accounts.filter((a) => a.group === 'later' && known(a) && eligible(now(a)))
  const goneUnknown = first.filter((a) => !known(a))
  const after = move.later.filter((b) => point.elapsed > 0 && b.time <= when)
  const unverified = [...move.original, ...after].filter(
    (b) => b.outcome === 'unclear' || b.outcome === 'pending',
  ).length
  const missing = accounts.filter((a) => !known(a) || a.missing.includes(0)).length
  const incomplete = !!(unverified + missing) || point.gap
  const credits = new Map<string, number>()
  for (const buy of move.original) {
    if (buy.account && buy.gain)
      credits.set(buy.account, (credits.get(buy.account) ?? 0) + Number(buy.gain) / 10 ** move.decimals)
  }
  const top = [...first].sort(
    (a, b) =>
      (credits.get(b.account) ?? 0) - (credits.get(a.account) ?? 0) || a.account.localeCompare(b.account),
  )[0]
  function change(exclude: boolean) {
    const group = first.filter((a) => !exclude || a !== top)
    const start = group.reduce((n, a) => n + atStart(a), 0)
    const end = group.reduce((n, a) => n + now(a), 0)
    const valid = group.length > 0 && group.every(known)
    const rate = valid ? relative(end, start) : null
    return { start, end, rate, valid, size: group.length }
  }
  const all = change(false),
    rest = change(true)
  const positive = first.reduce((sum, a) => sum + Math.max(now(a), 0), 0)
  return {
    point,
    when,
    accounts,
    atStart,
    now,
    known,
    first,
    kept,
    returned,
    history,
    left,
    joined,
    goneUnknown,
    after,
    missing,
    unverified,
    incomplete,
    top,
    all,
    rest,
    credits,
    total: kept.length + joined.length,
    priceChange: point.gap ? null : relative(point.price, move.price),
    share: top && positive > 0 && all.valid ? (100 * Math.max(now(top), 0)) / positive : null,
  }
}
export type Reading = ReturnType<typeof view>

// Fix both the horizon and threshold, independent of each follow's alert
// settings. Do not promote an earlier reading to the 15-minute checkpoint.
export function compareAt15(move: Move): Comparison {
  if (!move.points.some((p) => p.elapsed === 900)) return 'waiting'
  const group = view(move, 900, 0)
  if (group.incomplete) return 'incomplete'
  if (group.first.length < 5) return 'small'
  return { original: group.first.length, retained: group.kept.length, later: group.joined.length }
}

export function brief(move: Move, elapsed: number, min = 0) {
  const r = view(move, elapsed, min)
  const label = move.pool.symbol + ' · ' + duration(r.point.elapsed)
  const price = r.priceChange === null ? '' : ' Pool price ' + pct(r.priceChange) + '.'
  const group = r.first.length
    ? r.kept.length +
      ' of ' +
      r.first.length +
      ' original accounts qualify now. ' +
      (r.returned.length ? r.returned.length + ' qualified again after falling below the cutoff. ' : '') +
      r.joined.length +
      ' later accounts qualify.'
    : 'No original accounts qualified. ' + r.joined.length + ' later accounts qualify.'
  const limit = min ? ' Minimum $' + min + ' at the alert price.' : ''
  const rates =
    r.rest.rate === null || r.all.rate === null || !elapsed
      ? ''
      : ' Net tokens added by the original group ' +
        pct(r.all.rate) +
        '. Excluding its largest buyer ' +
        pct(r.rest.rate) +
        '.'
  const capped =
    move.saturated && r.after.length === move.later.length
      ? ' Later buys capped at ' + r.after.length + '.'
      : ''
  const warning = r.incomplete ? ' Partial data.' : ''
  return label + '. ' + group + limit + price + rates + capped + warning
}

// An event is dated when the second qualifying observation is available.
// With two simultaneous changes, the explanation of the original group wins.
export function signals(move: Move, prefs: Preferences): Message[] {
  const rows = move.points.map((p) => view(move, p.elapsed, prefs.min))
  const sent = new Set<Message['kind']>()
  const out: Message[] = []
  for (let i = 2; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i]
    if (a.incomplete || b.incomplete) continue
    const departed = [a, b].every((r) => r.first.length >= 5 && r.kept.length * 2 < r.first.length)
    const concentrated = [a, b].every(
      (r) =>
        r.first.length >= 3 &&
        r.all.rate !== null &&
        r.all.rate >= 0 &&
        r.rest.rate !== null &&
        r.rest.rate <= -30,
    )
    const already = new Set(a.joined.map((x) => x.account))
    const common = b.joined.filter((x) => already.has(x.account))
    const arrived = common.length >= Math.max(3, Math.ceil(b.first.length / 2))
    let kind: Message['kind'] | undefined,
      title = ''
    if (departed && prefs.mode !== 'arrival' && !sent.has('departure')) {
      kind = 'departure'
      title = 'Fewer than half the originals remain above their starting level'
    } else if (concentrated && prefs.mode === 'change' && !sent.has('concentration') && !departed) {
      kind = 'concentration'
      title = 'One buyer changes the direction of the move'
    } else if (arrived && prefs.mode !== 'departure' && !sent.has('arrival')) {
      kind = 'arrival'
      title = common.length + ' later accounts qualified twice in a row'
    }
    if (!kind) continue
    sent.add(kind)
    out.push({
      key: move.id + '-' + kind,
      id: move.id,
      symbol: move.pool.symbol,
      mint: move.pool.mint,
      time: b.when,
      elapsed: b.point.elapsed,
      read: false,
      kind,
      title,
      text: brief(move, b.point.elapsed, prefs.min),
      min: prefs.min,
    })
  }
  return out
}
