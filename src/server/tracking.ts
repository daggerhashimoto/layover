import { changesText, sizeChange, summarize, CHECK_DAYS } from '../shared/check'
import type { Check, Tracked, Moment } from '../shared/check'
import type { Message } from '../shared/types'
import { now, Problem, token } from './common'
import type { Repository } from './repository'

// Keep the saved reference and the last scheduled check separate from
// manual refreshes. Repeated taps cannot manufacture a persistent change.
export type TrackingRow = {
  user: string
  group_id: string
  first_id: string
  latest_id: string
  periodic_id: string
  generation: string
  created: number
  due: number | null
  failures: number
}

const offsets = [300, 900, 1800, 3600, 7200, 14400, 28800, 86400]
const lifetime = CHECK_DAYS * 86400
export function startTracking(repo: Repository, user: string, check: Check) {
  if (!check.buyers.length) throw new Problem(422, 'There are no verified accounts to watch.')
  if (repo.rows('SELECT 1 FROM check_follows WHERE user=? AND group_id=?', user, check.group).length)
    return
  if (repo.rows('SELECT 1 FROM check_follows WHERE user=? AND due IS NOT NULL', user).length >= 12)
    throw new Problem(
      409,
      'You can watch 12 groups at once. Stop an active watch in Following to add another.',
    )
  const stamp = now()
  repo.put('check:' + check.id, check, lifetime)
  const generation = token(12)
  repo.run(
    'INSERT INTO check_follows(user,group_id,first_id,latest_id,periodic_id,generation,created,due) VALUES(?,?,?,?,?,?,?,?)',
    user,
    check.group,
    check.id,
    check.id,
    check.id,
    generation,
    stamp,
    stamp + offsets[0],
  )
  remember(repo, generation, check)
}

function remember(repo: Repository, generation: string, check: Check) {
  const { kept, unknown } = summarize(check)
  repo.run(
    'INSERT OR IGNORE INTO check_history VALUES(?,?,?,?,?)',
    generation,
    check.id,
    check.current.at,
    kept,
    unknown,
  )
}

export function labelTracking(repo: Repository, user: string, group: string, label: string) {
  const sub = repo.rows<TrackingRow>(
    'SELECT * FROM check_follows WHERE user=? AND group_id=?',
    user,
    group,
  )[0]
  if (!sub) throw new Problem(404, 'This group is no longer in Following.')
  const trimmed = label.trim().replace(/\s+/g, ' ')
  if (trimmed) repo.run('INSERT OR REPLACE INTO labels VALUES(?,?,?)', user, sub.generation, trimmed)
  else repo.run('DELETE FROM labels WHERE user=? AND id=?', user, sub.generation)
}

export function stopTracking(repo: Repository, user: string, group: string) {
  const sub = repo.rows<TrackingRow>(
    'SELECT * FROM check_follows WHERE user=? AND group_id=?',
    user,
    group,
  )[0]
  if (!sub) return
  repo.run('DELETE FROM check_history WHERE generation=?', sub.generation)
  repo.run('DELETE FROM labels WHERE user=? AND id=?', user, sub.generation)
  repo.run('DELETE FROM check_follows WHERE user=? AND group_id=?', user, group)
}

const saved = (r: Repository, id: string) => r.get<Check>('check:' + id)

export function listTracking(repo: Repository, user: string): Tracked[] {
  const rows = repo.rows<TrackingRow & { label: string | null }>(
    'SELECT c.*,l.label FROM check_follows c LEFT JOIN labels l ON c.user=l.user AND c.generation=l.id WHERE c.user=? ORDER BY c.created DESC',
    user,
  )
  return rows.flatMap((row) => {
    const initial = saved(repo, row.first_id)
    const latest = row.first_id === row.latest_id ? initial : saved(repo, row.latest_id)
    if (!initial || !latest) return []
    const s = summarize({ ...latest, previous: initial.current })
    const moments = repo.rows<Moment>(
      'SELECT id,at,kept,unknown FROM check_history WHERE generation=? ORDER BY at',
      row.generation,
    )
    return [
      {
        group: row.group_id,
        first: initial.id,
        latest: latest.id,
        symbol: latest.pool.symbol,
        mint: latest.pool.mint,
        moments,
        label: row.label ?? undefined,
        incomplete: !!s.uncertain,
        share: s.share,
        priorShare: s.priorShare,
        at: latest.current.at,
        started: row.created,
        due: row.due,
        delayed: row.failures > 0,
        total: s.total,
        kept: s.kept,
        unknown: s.unknown,
        fell: s.fell,
        recovered: s.recovered,
        comparable: s.comparable ?? 0,
      },
    ]
  })
}

export function updateLatest(repo: Repository, user: string, check: Check) {
  const row = repo.rows<TrackingRow>(
    'SELECT * FROM check_follows WHERE user=? AND group_id=?',
    user,
    check.group,
  )[0]
  if (!row) return
  const prev = saved(repo, row.latest_id)
  if (prev && (check.current.slot < prev.current.slot || check.current.at < prev.current.at)) return
  repo.run(
    'UPDATE check_follows SET latest_id=? WHERE user=? AND group_id=?',
    check.id,
    user,
    check.group,
  )
}

export function trackEvent(
  first: Check,
  prior: Check,
  latest: Check,
  complete: boolean,
): Pick<Message, 'kind' | 'title' | 'text'> | undefined {
  const result = summarize({ ...latest, previous: first.current })
  const earlier = summarize({ ...prior, previous: first.current })
  const { kept, total, unknown } = result
  const movement = sizeChange(result)
  const description =
    kept +
    ' of ' +
    total +
    ' held at least half. ' +
    (unknown ? unknown + ' unknown. ' : '') +
    (movement ? 'Buy size left ' + movement + '. ' : '')
  if (complete)
    return {
      kind: 'recap',
      title: 'Your 24-hour buyer check',
      text: description + changesText({ ...result, comparable: result.comparable ?? 0 }),
    }
  if (
    first.id === prior.id ||
    latest.current.slot <= prior.current.slot ||
    result.comparable !== total ||
    earlier.comparable !== total
  )
    return
  const persistent = result.changes.filter((a) =>
    earlier.changes.some((b) => a.buyer.account === b.buyer.account && a.up === b.up),
  )
  if (!persistent.length) return
  const down = persistent.filter((x) => !x.up).length
  const up = persistent.length - down
  const title =
    down && up
      ? 'Different buyers are holding now'
      : down
        ? down + (down === 1 ? ' buyer fell' : ' buyers fell') + ' below half'
        : up + (up === 1 ? ' buyer is' : ' buyers are') + ' back at half or more'
  return { kind: 'shift', title, text: description + 'The change held for two scheduled checks.' }
}

// This function is synchronous so the job can commit the inbox entry,
// next scheduled observation and updated reference as one transaction.
export function finishTracking(repo: Repository, row: TrackingRow, next: Check) {
  const active = repo.rows<TrackingRow>(
    'SELECT * FROM check_follows WHERE generation=?',
    row.generation,
  )[0]
  if (
    !active ||
    active.periodic_id !== row.periodic_id ||
    active.due !== row.due ||
    active.group_id !== next.group
  )
    return
  const first = saved(repo, row.first_id)
  const prior = saved(repo, row.periodic_id)
  if (!first || !prior) {
    stopTracking(repo, row.user, row.group_id)
    return
  }
  if (row.due === null || next.current.at < row.due || next.current.slot <= prior.current.slot)
    throw new Problem(503, 'Waiting for a newer balance reading.')
  const elapsed = next.current.at - row.created
  const due = offsets.find((x) => x > elapsed)
  updateLatest(repo, row.user, next)
  if (!repo.rows('SELECT 1 FROM check_history WHERE generation=? LIMIT 1', row.generation).length) {
    // Keep both sides of a comparison for watches created before history was stored.
    remember(repo, row.generation, first)
    remember(repo, row.generation, prior)
  }
  remember(repo, row.generation, next)
  repo.run(
    'UPDATE check_follows SET periodic_id=?,due=?,failures=0 WHERE generation=?',
    next.id,
    due ? row.created + due : null,
    row.generation,
  )
  const result = trackEvent(first, prior, next, !due)
  if (!result) return
  const item: Message = {
    ...result,
    key: row.generation + '-' + result.kind,
    id: row.group_id,
    checkId: next.id,
    symbol: first.pool.symbol,
    mint: first.pool.mint,
    time: next.current.at,
    elapsed,
    read: false,
    min: 0,
  }
  const inserted = repo.run(
    'INSERT OR IGNORE INTO messages(user,id,kind,item,time) VALUES(?,?,?,?,?)',
    row.user,
    row.generation,
    item.kind,
    JSON.stringify(item),
    item.time,
  )
  const chat = repo.chat(row.user)
  if (inserted && chat) return { user: row.user, chat, item }
}
