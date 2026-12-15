import { capture } from './capture'
import { bestPool, checkPath } from '../shared/check'
import { Checks } from './checks'
import { finishTracking, type TrackingRow } from './tracking'
import { observations } from './window'
import { Problem, token, now, mapLimit } from './common'
import type { Config } from './common'
import { Market } from './market'
import { Rpc } from './solana'
import type { History, Tx } from './solana'
import type { CreateInput, Move } from '../shared/types'
import { pin, prepare, resolve, FINALITY_BUFFER, lastDue } from './pipeline'
import type { Repository, Ticket } from './repository'
import { deliver } from './telegram'

export class Jobs {
  market: Market
  rpc: Rpc
  checks: Checks
  constructor(
    private repo: Repository,
    private cfg: Config,
    private storage: DurableObjectStorage,
  ) {
    this.market = new Market(cfg, repo)
    this.rpc = new Rpc(cfg)
    this.checks = new Checks(repo, this.market, this.rpc, !!cfg.COINGECKO_API_KEY)
  }
  async wake() {
    const due = this.repo.rows<{ d: number | null }>(
      'SELECT min(due) d FROM (SELECT min(due) due FROM receipts UNION ALL SELECT min(due) FROM check_follows)',
    )[0].d
    if (due === null) return
    const current = await this.storage.getAlarm()
    const time = Math.max(Date.now() + 100, due * 1000)
    if (current === null || current > time) await this.storage.setAlarm(time)
  }
  async create(input: CreateInput, owner: string) {
    const r = this.repo
    r.limit('create:' + owner, 10, 600)
    let tape = await this.market.at(input.pool, input.time, input.size)
    const seed = pin(token(12), tape, input)
    const ttlKey = 'pinned:' + input.pool + ':' + seed.slot + ':' + input.size
    const reusable = () => {
      const recent = r.get<string>(ttlKey)
      if (!recent) return
      const ticket = r.ticket(recent)
      if (!ticket) return
      if (
        ticket.seed ||
        ticket.due ||
        r.receipt(recent)!.points.at(-1)!.elapsed >= lastDue(now(), seed.at)
      )
        return recent
    }
    const recent = reusable()
    if (recent) return recent
    r.limit('new-moves', 60, 600)
    const pending = r.rows<{ n: number }>(
      'SELECT count(*) n FROM receipts WHERE seed IS NOT NULL AND due IS NOT NULL',
    )[0].n
    if (pending >= 20)
      throw new Problem(429, 'The verification queue is full. Please retry in a few minutes.')
    const stamp = now()
    if (tape.until !== undefined) {
      tape = await observations(seed, tape, stamp, (from, to) => this.market.range(seed.pool, from, to))
      // Another visitor may have submitted this exact trade while a
      // historical range was loading.
      const shared = reusable()
      if (shared) return shared
    }
    const buffer = capture(seed, tape)
    r.put('capture:' + seed.id, buffer, 2 * 86400)
    r.queue(prepare(seed, tape, stamp, buffer))
    r.put(ttlKey, seed.id, 86400)
    await this.wake()
    return seed.id
  }
  async followMint(user: string, address: string) {
    const { pools } = await this.market.search(address)
    const p = bestPool(pools, address)
    if (!p) throw new Problem(404, 'No active pool with that base mint.')
    const tape = await this.market.tape(p.address)
    const t = tape.trades.findLast((x) => x.time <= now() - FINALITY_BUFFER)
    if (!t) throw new Problem(409, 'No settled trades in this window.')
    const id = await this.create({ pool: p.address, time: t.time, sig: t.sig, size: 13 }, user)
    this.repo.subscribe(user, id, { mode: 'change', min: 0 }, true)
    await this.wake()
    return id
  }
  private async update(t: Ticket) {
    const r = this.repo
    const prior = t.body ? (JSON.parse(t.body) as Move) : undefined
    if (prior && !r.count(t.id)) {
      r.run('UPDATE receipts SET due=NULL,seed=NULL WHERE id=?', t.id)
      return
    }
    let seed = t.seed ? (JSON.parse(t.seed) as Move) : undefined
    if (!seed) {
      if (!prior) throw new Problem(500, 'The selected moment could not be restored.')
      let tape = await this.market.tape(prior.pool.address)
      const stamp = now()
      const elapsed = prior.points.at(-1)!.elapsed
      if (
        this.cfg.COINGECKO_API_KEY &&
        lastDue(stamp, prior.at) > elapsed &&
        (!tape.trades.length ||
          ((tape.clipped || stamp - prior.at - elapsed >= 86400) &&
            tape.trades[0].time > prior.at + elapsed))
      ) {
        tape = await observations(prior, tape, stamp, (from, to) =>
          this.market.range(prior.pool, from, to),
        )
      }
      if (!r.count(t.id)) return
      const buffer = capture(prior, tape, r.get('capture:' + t.id))
      r.put('capture:' + t.id, buffer, 2 * 86400)
      if (lastDue(stamp, prior.at) <= elapsed) {
        r.run('UPDATE receipts SET failures=0,issue=NULL WHERE id=?', t.id)
        r.setDue(prior)
        return
      }
      seed = prepare(prior, tape, stamp, buffer)
      r.run('UPDATE receipts SET seed=?,checks=0 WHERE id=?', JSON.stringify(seed), t.id)
    }
    const start = seed.original[0].slot
    const end = seed.at + seed.points.at(-1)!.elapsed
    const historyKey = 'history:' + seed.id + ':' + seed.stamp + ':'
    const facts = new Map<string, unknown>()
    const read = <T>(key: string): T | undefined => {
      if (!facts.has(key)) facts.set(key, r.get<T>(key))
      return facts.get(key) as T | undefined
    }
    const tasks = {
      tx: (sig: string) => read<Tx | null>('tx:' + sig),
      history: (acc: string) => read<History>(historyKey + acc),
    }
    const job = resolve(seed, tasks, prior)
    if (!('calls' in job)) {
      const messages = this.storage.transactionSync(() => r.finish(job))
      for (const event of messages) {
        if (r.chat(event.user) !== event.chat) continue
        const ok = await deliver(this.cfg, {
          chat: event.chat,
          text:
            event.item.title +
            '\n' +
            event.item.text +
            '\n' +
            this.cfg.PUBLIC_ORIGIN +
            '/r/' +
            job.id +
            '?t=' +
            event.item.elapsed +
            '&min=' +
            event.item.min,
        })
        if (!ok) r.put('telegram-failed:' + event.user, true, 86400)
      }
      return
    }
    const batch = job.calls.slice(0, this.cfg.SOLANA_RPC_URL ? 12 : 8)
    let error: unknown
    let count = 0
    await mapLimit(batch, this.cfg.SOLANA_RPC_URL ? 4 : 1, async (call) => {
      if (error) return
      try {
        if (call.kind === 'tx') {
          const tx = await this.rpc.transaction(call.key)
          r.put('tx:' + call.key, tx, tx ? 2 * 86400 : 900)
        } else {
          const history = await this.rpc.history(call.key, start, end)
          r.put(historyKey + call.key, history, 3600)
        }
        count++
      } catch (e) {
        error = e
      }
    })
    if (prior && !r.count(t.id)) return
    r.run(
      'UPDATE receipts SET phase=?,pending=?,checks=checks+?,due=? WHERE id=?',
      job.phase,
      job.calls.length - count,
      count,
      now() + 1,
      t.id,
    )
    if (error) throw error
    r.run('UPDATE receipts SET failures=0,issue=NULL WHERE id=?', t.id)
  }
  private async observe(row: TrackingRow) {
    const r = this.repo
    try {
      // The shared result is self-contained and compares to the saved check.
      // finishTracking separately verifies the preceding scheduled observation.
      const first = this.checks.get(row.first_id)
      const fresh = await this.checks.run(first.pool.address, null, first)
      const event = this.storage.transactionSync(() => finishTracking(r, row, fresh))
      if (event && r.chat(event.user) === event.chat) {
        const ok = await deliver(this.cfg, {
          chat: event.chat,
          text: [
            event.item.symbol + ' · ' + event.item.title,
            event.item.text,
            this.cfg.PUBLIC_ORIGIN + checkPath(fresh.id),
          ].join('\n'),
        })
        if (!ok) r.put('telegram-failed:' + event.user, true, 86400)
      }
    } catch {
      const next = now() + Math.min(15 * 2 ** Math.min(row.failures, 6), 900)
      r.run(
        'UPDATE check_follows SET failures=failures+1,due=? WHERE generation=? AND due=?',
        next > row.created + 90000 ? null : next,
        row.generation,
        row.due,
      )
    }
  }
  async tick() {
    const r = this.repo
    const ticket = r.rows<Ticket>(
      'SELECT * FROM receipts WHERE due<=? ORDER BY due, rowid LIMIT 1',
      now(),
    )[0]
    const follow = r.rows<TrackingRow>(
      'SELECT * FROM check_follows WHERE due<=? ORDER BY due, rowid LIMIT 1',
      now(),
    )[0]
    try {
      if (follow && (!ticket || follow.due! <= ticket.due!)) return await this.observe(follow)
      if (ticket) await this.update(ticket)
    } catch (error) {
      if (ticket) {
        const attempts = (r.ticket(ticket.id)?.checks > ticket.checks ? 0 : ticket.failures) + 1
        const reason =
          error instanceof Problem ? error.message : 'The verification service hit a temporary error.'
        const paused = attempts >= 8 && !ticket.body
        const delay =
          (error instanceof Problem && error.status === 429 ? 10 : 6) * 2 ** Math.min(3, attempts - 1)
        const retry =
          paused || (ticket.body && (!r.count(ticket.id) || ticket.expires < now()))
            ? null
            : now() + delay
        r.run(
          'UPDATE receipts SET issue=?,failures=?,due=? WHERE id=?',
          reason,
          attempts,
          retry,
          ticket.id,
        )
      }
    } finally {
      await this.wake()
    }
  }
}
