import { captureAt } from './capture'
import type { Store } from './market'
import type { Move, Watch, Message, Preferences, Progress, DeskData } from '../shared/types'
import type { Config } from './common'
import { compareAt15, signals, view } from '../shared/analysis'
import { now, Problem, token } from './common'
import { recording } from './records'
import { enabled } from './telegram'
import { CLOCK } from '../shared/types'
import { FINALITY_BUFFER } from './pipeline'
import { listTracking } from './tracking'
import { CHECK_DAYS } from '../shared/check'

export type Ticket = {
  id: string
  seed: string | null
  body: string | null
  due: number | null
  expires: number
  checks: number
  phase: string
  pending: number
  failures: number
  issue: string | null
}
type Subscription = {
  user: string
  id: string
  min: number
  mode: Preferences['mode']
  created: number
  through: number
}
const DAY = 86400
export const expiry = () => now() + 30 * DAY

// All rows live in one SQLite-backed object for this deployment. Public
// receipts and browser-owned subscriptions are deliberately separate.
export class Repository implements Store {
  constructor(private db: SqlStorage) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS receipts (
        id TEXT PRIMARY KEY, seed TEXT, body TEXT, due INTEGER, expires INTEGER,
        checks INTEGER DEFAULT 0, phase TEXT DEFAULT 'Preparing the tape', pending INTEGER DEFAULT 0,
        failures INTEGER DEFAULT 0, issue TEXT
      );
      CREATE INDEX IF NOT EXISTS scheduled ON receipts(due);
      CREATE TABLE IF NOT EXISTS follows (
        user TEXT, id TEXT, min REAL, mode TEXT, created INTEGER, through INTEGER, PRIMARY KEY(user,id)
      );
      CREATE INDEX IF NOT EXISTS viewers ON follows(id);
      CREATE TABLE IF NOT EXISTS check_follows (
        user TEXT, group_id TEXT, first_id TEXT, latest_id TEXT, periodic_id TEXT,
        generation TEXT UNIQUE, created INTEGER, due INTEGER, failures INTEGER DEFAULT 0,
        PRIMARY KEY(user,group_id)
      );
      CREATE INDEX IF NOT EXISTS group_schedule ON check_follows(due);
      CREATE TABLE IF NOT EXISTS check_history (
        generation TEXT, id TEXT, at INTEGER, kept INTEGER, unknown INTEGER, PRIMARY KEY(generation,id)
      );
      CREATE TABLE IF NOT EXISTS labels (user TEXT, id TEXT, label TEXT, PRIMARY KEY(user,id));
      CREATE TABLE IF NOT EXISTS messages (
        user TEXT, id TEXT, kind TEXT, item TEXT, time INTEGER, seen INTEGER DEFAULT 0,
        PRIMARY KEY(user,id,kind)
      );
      CREATE TABLE IF NOT EXISTS bot (user TEXT PRIMARY KEY,chat TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS pairs (user TEXT PRIMARY KEY,code TEXT UNIQUE,expires INTEGER);
      CREATE TABLE IF NOT EXISTS facts (key TEXT PRIMARY KEY,value TEXT,expires INTEGER);
      CREATE INDEX IF NOT EXISTS stale ON facts(expires);
      CREATE TABLE IF NOT EXISTS limits (name TEXT PRIMARY KEY, hits INTEGER, expires INTEGER);
    `)
  }
  rows<T>(sql: string, ...args: (string | number | null)[]): T[] {
    return this.db.exec(sql, ...args).toArray() as T[]
  }
  run(sql: string, ...args: (string | number | null)[]) {
    return this.db.exec(sql, ...args).rowsWritten
  }
  put(key: string, value: unknown, ttl: number) {
    this.run('INSERT OR REPLACE INTO facts VALUES(?,?,?)', key, JSON.stringify(value), now() + ttl)
  }
  get<T>(key: string): T | undefined {
    const row = this.rows<{ value: string }>(
      'SELECT value FROM facts WHERE key=? AND expires>?',
      key,
      now(),
    )[0]
    return row ? (JSON.parse(row.value) as T) : undefined
  }
  limit(name: string, max: number, period: number) {
    const n = now()
    const row = this.rows<{ hits: number }>(
      `INSERT INTO limits VALUES(?,1,?)
      ON CONFLICT(name) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
      expires=CASE WHEN expires<=? THEN ? ELSE expires END RETURNING hits`,
      name,
      n + period,
      n,
      n,
      n + period,
    )[0]
    if (row.hits > max) throw new Problem(429, 'Too many requests. Please wait before trying again.')
  }
  clean() {
    const n = now()
    this.run('DELETE FROM facts WHERE expires<=?', n)
    this.run('DELETE FROM limits WHERE expires<=?', n)
    this.run('DELETE FROM pairs WHERE expires<=?', n)
    this.run('DELETE FROM check_follows WHERE created<=?', n - CHECK_DAYS * DAY)
    this.run('DELETE FROM check_history WHERE generation NOT IN (SELECT generation FROM check_follows)')
    this.run('DELETE FROM receipts WHERE expires<=? AND due IS NULL', n)
    this.run(
      "DELETE FROM follows WHERE id NOT IN ('santa','trump','penguin') AND id NOT IN (SELECT id FROM receipts)",
    )
    this.run(
      'DELETE FROM labels WHERE NOT EXISTS (SELECT 1 FROM follows f WHERE f.user=labels.user AND f.id=labels.id) AND NOT EXISTS (SELECT 1 FROM check_follows c WHERE c.user=labels.user AND c.generation=labels.id)',
    )
    this.run('DELETE FROM messages WHERE time<?', n - 30 * DAY)
  }
  ticket(id: string) {
    return this.rows<Ticket>('SELECT * FROM receipts WHERE id=?', id)[0]
  }
  receipt(id: string): Move | undefined {
    const fixture = recording(id)
    if (fixture) return fixture
    const body = this.ticket(id)?.body
    if (body) return JSON.parse(body) as Move
  }
  progress(t: Ticket): Progress {
    const seed = t.seed ? (JSON.parse(t.seed) as Move) : undefined
    return {
      id: t.id,
      phase: t.phase,
      checks: t.checks,
      pending: t.pending,
      failed: t.due === null,
      reason: t.issue ?? undefined,
      retryAt: t.issue ? t.due : null,
      symbol: seed?.pool.symbol,
      mint: seed?.pool.mint,
      at: seed?.at,
      sample: seed?.sample,
    }
  }
  queue(seed: Move) {
    this.run(
      'INSERT INTO receipts(id,seed,due,expires) VALUES(?,?,?,?)',
      seed.id,
      JSON.stringify(seed),
      now(),
      expiry(),
    )
  }
  count(id: string) {
    return this.rows<{ n: number }>('SELECT COUNT(*) AS n FROM follows WHERE id=?', id)[0].n
  }
  setDue(m: Move) {
    const next = CLOCK.find((t) => t > m.points.at(-1)!.elapsed)
    const early = captureAt(m, this.get('capture:' + m.id))
    const due =
      next && !m.recorded && this.count(m.id)
        ? Math.min(m.at + next + FINALITY_BUFFER, early ?? Infinity)
        : null
    this.run('UPDATE receipts SET due=?,expires=? WHERE id=? AND seed IS NULL', due, expiry(), m.id)
  }
  subscribe(user: string, id: string, prefs: Preferences, allowPending = false) {
    const m = this.receipt(id)
    if (!m && !(allowPending && this.ticket(id))) throw new Problem(404, 'This receipt is not ready yet.')
    const n = this.rows<{ n: number }>(
      'SELECT COUNT(*) AS n FROM follows WHERE user=? AND id<>?',
      user,
      id,
    )[0].n
    if (n >= 12) throw new Problem(409, 'You can follow 12 moves. Remove one first.')
    this.run(
      `INSERT INTO follows VALUES(?,?,?,?,?,?) ON CONFLICT(user,id)
      DO UPDATE SET min=excluded.min,mode=excluded.mode,through=excluded.through`,
      user,
      id,
      prefs.min,
      prefs.mode,
      now(),
      m?.points.at(-1)?.elapsed ?? 0,
    )
    if (prefs.sourceLabel !== undefined && !m?.recorded) {
      const label = prefs.sourceLabel.trim().replace(/\s+/g, ' ')
      if (label) this.run('INSERT OR REPLACE INTO labels VALUES(?,?,?)', user, id, label)
      else this.run('DELETE FROM labels WHERE user=? AND id=?', user, id)
    }
    if (m && !m.recorded) this.setDue(m)
  }
  unsubscribe(user: string, id: string) {
    const removed = this.run('DELETE FROM follows WHERE user=? AND id=?', user, id)
    this.run('DELETE FROM labels WHERE user=? AND id=?', user, id)
    if (!this.count(id))
      this.run('UPDATE receipts SET due=NULL,seed=NULL WHERE id=? AND body IS NOT NULL', id)
    return !!removed
  }
  finish(m: Move) {
    this.run(
      'UPDATE receipts SET body=?,seed=NULL,due=NULL,phase=?,issue=NULL,failures=0 WHERE id=?',
      JSON.stringify(m),
      'Complete',
      m.id,
    )
    this.setDue(m)
    const out: { user: string; chat: string; item: Message }[] = []
    const watches = this.rows<Subscription>('SELECT * FROM follows WHERE id=?', m.id)
    for (const w of watches) {
      for (const item of signals(m, w)) {
        if (item.elapsed <= w.through || item.time < w.created) continue
        const inserted = this.run(
          'INSERT OR IGNORE INTO messages(user,id,kind,item,time) VALUES(?,?,?,?,?)',
          w.user,
          m.id,
          item.kind,
          JSON.stringify(item),
          item.time,
        )
        const chat = this.chat(w.user)
        if (inserted && chat) out.push({ user: w.user, chat, item })
      }
      this.run(
        'UPDATE follows SET through=? WHERE user=? AND id=?',
        m.points.at(-1)!.elapsed,
        w.user,
        m.id,
      )
    }
    return out
  }
  list(user: string): Watch[] {
    const subs = this.rows<Subscription & { label: string | null }>(
      'SELECT f.*,l.label FROM follows f LEFT JOIN labels l ON l.user=f.user AND l.id=f.id WHERE f.user=? ORDER BY f.created DESC',
      user,
    )
    return subs.flatMap((w) => {
      const ticket = this.ticket(w.id)
      const m = this.receipt(w.id)
      if (!m) return []
      const s = view(m, m.points.at(-1)!.elapsed, w.min)
      return [
        {
          id: m.id,
          symbol: m.pool.symbol,
          mint: m.pool.mint,
          quote: m.pool.quote,
          venue: m.pool.venue,
          at: m.at,
          recorded: m.recorded,
          sourceLabel: w.label ?? undefined,
          comparison: w.label ? compareAt15(m) : undefined,
          sample: m.sample,
          followed: w.created,
          elapsed: s.point.elapsed,
          original: s.first.length,
          retained: s.kept.length,
          joined: s.joined.length,
          partial: s.incomplete,
          priceChange: s.priceChange,
          min: w.min,
          mode: w.mode,
          next: ticket?.due ?? null,
          delayed: !!ticket?.issue,
        },
      ]
    })
  }
  desk(user: string, cfg: Config): DeskData {
    const pending = this.rows<Ticket>(
      'SELECT r.* FROM follows f JOIN receipts r ON f.id=r.id WHERE f.user=? AND r.body IS NULL ORDER BY f.created DESC',
      user,
    ).map((ticket) => this.progress(ticket))
    const messages = this.rows<{ item: string; seen: number }>(
      'SELECT item,seen FROM messages WHERE user=? ORDER BY time DESC LIMIT 80',
      user,
    ).map((r) => ({ ...(JSON.parse(r.item) as Message), read: !!r.seen }))
    return {
      messages,
      pending,
      watches: this.list(user),
      tracking: listTracking(this, user),
      telegram: {
        enabled: enabled(cfg),
        linked: !!this.chat(user),
        bot: cfg.TELEGRAM_BOT_USERNAME,
        failed: this.get<boolean>('telegram-failed:' + user),
      },
    }
  }
  pair(user: string) {
    const code = token(20),
      expires = now() + 600
    this.run('INSERT OR REPLACE INTO pairs VALUES(?,?,?)', user, code, expires)
    return { code, expires }
  }
  link(code: string, chat: string) {
    const user = this.rows<{ user: string }>(
      'SELECT user FROM pairs WHERE code=? AND expires>?',
      code,
      now(),
    )[0]?.user
    if (!user) return false
    this.run('DELETE FROM pairs WHERE user=?', user)
    this.run('INSERT OR REPLACE INTO bot VALUES(?,?)', user, chat)
    return true
  }
  chat(user: string) {
    return this.rows<{ chat: string }>('SELECT chat FROM bot WHERE user=?', user)[0]?.chat
  }
  user(chat: string) {
    return this.rows<{ user: string }>('SELECT user FROM bot WHERE chat=?', chat)[0]?.user
  }
  unlink(user: string) {
    this.run('DELETE FROM pairs WHERE user=?', user)
    this.run('DELETE FROM bot WHERE user=?', user)
    this.run('DELETE FROM facts WHERE key=?', 'telegram-failed:' + user)
  }
  clear(user: string) {
    for (const r of this.rows<{ id: string }>('SELECT id FROM follows WHERE user=?', user))
      this.unsubscribe(user, r.id)
    this.unlink(user)
    this.run('DELETE FROM labels WHERE user=?', user)
    this.run(
      'DELETE FROM check_history WHERE generation IN (SELECT generation FROM check_follows WHERE user=?)',
      user,
    )
    this.run('DELETE FROM check_follows WHERE user=?', user)
    this.run('DELETE FROM messages WHERE user=?', user)
  }
}
