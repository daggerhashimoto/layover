import { DurableObject } from 'cloudflare:workers'
import { z } from 'zod'
import { Jobs } from './jobs'
import { labelTracking, listTracking, startTracking, stopTracking, updateLatest } from './tracking'
import { bestPool, CHECK_ID, checkBrief, type Check } from '../shared/check'
import { Repository } from './repository'
import { now, Problem, token, hash } from './common'
import type { Config } from './common'
import { enabled, reply, deliver } from './telegram'
import { searchSignature } from './solana'
import { BUY_COUNTS, ID_RE, SIG_RE, POOL_RE } from '../shared/types'
import { identifier } from '../shared/lookup'
import { brief } from '../shared/analysis'
import { serveVideo } from './video'

interface Env extends Config {
  ASSETS: Fetcher
  DESK: DurableObjectNamespace<Desk>
}
const create = z.object({
  pool: z.string().regex(POOL_RE),
  sig: z.string().regex(SIG_RE),
  time: z.number().int().positive(),
  size: z.number().refine((n) => BUY_COUNTS.some((x) => x === n)),
})
const label = z
  .string()
  .trim()
  .max(40)
  .regex(/^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]*$/)
const settings = z.object({
  min: z.union([z.literal(0), z.literal(5)]),
  mode: z.enum(['arrival', 'departure', 'change']),
  sourceLabel: label.optional(),
})
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
async function body(req: Request, limit = 4096): Promise<unknown> {
  if (!req.headers.get('content-type')?.startsWith('application/json'))
    throw new Problem(415, 'Expected JSON.')
  if (Number(req.headers.get('content-length')) > limit) throw new Problem(413, 'Request too large.')
  let bytes = 0,
    raw = ''
  const text = new TextDecoder()
  const stream = req.body?.getReader()
  if (!stream) throw new Problem(400, 'Missing request data.')
  while (true) {
    const chunk = await stream.read()
    if (chunk.done) break
    bytes += chunk.value.length
    if (bytes > limit) {
      await stream.cancel()
      throw new Problem(413, 'Request too large.')
    }
    raw += text.decode(chunk.value, { stream: true })
  }
  try {
    return JSON.parse(raw + text.decode())
  } catch {
    throw new Problem(400, 'Invalid JSON.')
  }
}

export class Desk extends DurableObject<Env> {
  repo: Repository
  jobs: Jobs
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.repo = new Repository(ctx.storage.sql)
    this.jobs = new Jobs(this.repo, env, ctx.storage)
  }
  async alarm() {
    await this.jobs.tick()
  }
  private async webhook(req: Request) {
    const cfg = this.env,
      r = this.repo
    if (
      !enabled(cfg) ||
      req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== cfg.TELEGRAM_WEBHOOK_SECRET
    )
      throw new Problem(403, 'Invalid webhook.')
    const payload = await body(req, 32768)
    const update = z.object({ update_id: z.number().int() }).safeParse(payload)
    if (!update.success || r.get('update:' + update.data.update_id)) return json({ ok: true })
    r.put('update:' + update.data.update_id, true, 86400)
    this.ctx.waitUntil(this.answerPrivate(payload))
    return json({ ok: true })
  }
  private async answerPrivate(payload: unknown) {
    const cfg = this.env,
      r = this.repo
    let guard: string | undefined
    const response = await reply(
      payload,
      {
        link: (code, chat) => r.link(code, chat),
        unlink: (chat) => {
          const user = r.user(chat)
          if (user) r.unlink(user)
        },
        list: (chat) => {
          const user = r.user(chat)
          guard = user
          return user ? r.list(user) : undefined
        },
        tracking: (chat) => {
          const user = r.user(chat)
          return user ? listTracking(r, user) : []
        },
        check: async (chat, key, action) => {
          const user = r.user(chat)
          if (!user || user !== guard) throw new Problem(403, 'Link Telegram first.')
          r.limit('bot-check:' + user, 15, 300)
          const checks = this.jobs.checks
          if (action === 'token') {
            const pool = bestPool((await this.jobs.market.search(key)).pools, key)
            if (!pool) throw new Problem(404, 'No matching pool. Check the address and try again.')
            return checks.run(pool.address, user)
          }
          const saved = checks.get(key)
          if (action === 'save') {
            startTracking(r, user, saved)
            await this.jobs.wake()
            return saved
          }
          const next = await checks.run(saved.pool.address, user, saved)
          if (r.user(chat) === user) updateLatest(r, user, next)
          return next
        },
        stop: (chat, id) => {
          const user = r.user(chat)
          if (user) {
            const tracked = listTracking(r, user).find(
              (x) => x.group === id || x.latest === id || x.first === id,
            )
            if (tracked) {
              stopTracking(r, user, tracked.group)
              return true
            }
          }
          return user ? r.unsubscribe(user, id) : false
        },
        watch: (chat, address) => {
          const user = r.user(chat)
          if (!user) throw new Problem(403, 'Link Telegram first.')
          return this.jobs.followMint(user, address)
        },
      },
      cfg.PUBLIC_ORIGIN!,
    )
    if (response && (!guard || r.user(response.chat) === guard)) await deliver(cfg, response)
  }
  private async route(req: Request, user: string) {
    const url = new URL(req.url),
      method = req.method,
      q = url.searchParams,
      r = this.repo
    const path = url.pathname.slice(5).split('/'),
      [name, id] = path
    const ip = await hash(req.headers.get('CF-Connecting-IP') ?? 'local')
    if (!r.get('sweep')) {
      r.clean()
      r.put('sweep', true, 900)
    }
    if (method === 'POST' && name === 'telegram' && id === 'hook') return this.webhook(req)
    if (
      method !== 'GET' &&
      (req.headers.get('X-Layover') !== 'web' ||
        (req.headers.has('origin') && req.headers.get('origin') !== url.origin))
    )
      throw new Problem(403, 'Use the Layover app for this action.')
    r.limit('requests:' + ip, 240, 60)
    if (name === 'checks') {
      const checks = this.jobs.checks
      if (method === 'POST' && path.length === 1) {
        const { pool } = z
          .object({ pool: z.string().regex(POOL_RE) })
          .strict()
          .parse(await body(req))
        return json(await checks.run(pool, ip))
      }
      if (path.length === 3 && path[2] === 'label' && CHECK_ID.test(id) && method === 'PUT') {
        const change = z
          .object({ label })
          .strict()
          .parse(await body(req))
        labelTracking(r, user, checks.get(id).group, change.label)
        return json(r.desk(user, this.env))
      }
      if (
        path.length === 3 &&
        path[2] === 'watch' &&
        CHECK_ID.test(id) &&
        (method === 'PUT' || method === 'DELETE')
      ) {
        const snapshot = checks.get(id)
        if (method === 'PUT') {
          r.limit('watch:' + ip, 30, 300)
          startTracking(r, user, snapshot)
          await this.jobs.wake()
        } else stopTracking(r, user, snapshot.group)
        return json(r.desk(user, this.env))
      }
      if (path.length === 2 && CHECK_ID.test(id)) {
        const snapshot = checks.get(id)
        if (method === 'GET') return json(snapshot)
        if (method === 'POST') {
          const next = await checks.run(snapshot.pool.address, ip, snapshot)
          updateLatest(r, user, next)
          return json(next)
        }
      }
      throw new Problem(404, 'No matching check.')
    }
    if (method === 'GET' && name === 'desk') return json(r.desk(user, this.env))
    if (method === 'DELETE' && name === 'desk') {
      r.clear(user)
      return json({ ok: true })
    }
    if (method === 'GET' && name === 'search') {
      r.limit('data:' + ip, 40, 60)
      const term = identifier(q.get('q') ?? '')
      if (term === null) throw new Problem(400, 'Paste a Solana address, transaction or token symbol.')
      return json(
        SIG_RE.test(term)
          ? await searchSignature(this.jobs.market, this.jobs.rpc, term)
          : await this.jobs.market.search(term),
      )
    }
    if (method === 'GET' && name === 'tape' && POOL_RE.test(id ?? '')) {
      r.limit('data:' + ip, 40, 60)
      const until = q.get('until')
      const tape = until ? await this.jobs.market.at(id, Number(until)) : await this.jobs.market.tape(id)
      return json({ ...tape, serverTime: now(), canRange: !!this.env.COINGECKO_API_KEY })
    }
    if (name === 'moves' && method === 'POST' && !id) {
      const input = create.parse(await body(req))
      const key = await this.jobs.create(input, ip)
      return json({ id: key }, 201)
    }
    if (name === 'moves' && ID_RE.test(id)) {
      const t = r.ticket(id),
        m = r.receipt(id)
      if (method === 'GET') {
        if (!m && t) return json({ job: r.progress(t) }, 202)
        if (!m) throw new Problem(404, 'This receipt does not exist or has expired.')
        const watching = t && r.rows('SELECT 1 FROM follows WHERE user=? AND id=?', user, id).length > 0
        return json({
          move: m,
          next: watching ? (t?.due ?? null) : null,
          delayed: !!(watching && t?.issue),
        })
      }
      if (method === 'POST' && path[2] === 'retry' && t) {
        r.limit('retry:' + ip, 5, 300)
        if (!m && !t.due) {
          r.run('UPDATE receipts SET due=?,failures=0,issue=NULL WHERE id=?', now(), id)
          await this.jobs.wake()
        }
        return json({ ok: true })
      }
    }
    if (name === 'follow' && ID_RE.test(id)) {
      if (method === 'PUT') {
        r.subscribe(user, id, settings.parse(await body(req)), true)
        await this.jobs.wake()
        return json(r.desk(user, this.env))
      }
      if (method === 'DELETE') {
        r.unsubscribe(user, id)
        return json(r.desk(user, this.env))
      }
    }
    if (method === 'POST' && name === 'read') {
      if (path.length === 1) r.run('UPDATE messages SET seen=1 WHERE user=?', user)
      else if (path.length === 2 && /^[a-z0-9]{1,24}-[a-z]+$/.test(id)) {
        const [receipt, kind] = id.split('-')
        r.run('UPDATE messages SET seen=1 WHERE user=? AND id=? AND kind=?', user, receipt, kind)
      } else throw new Problem(400, 'Unknown inbox item.')
      return json(r.desk(user, this.env))
    }
    if (name === 'telegram' && id === 'link') {
      if (method === 'DELETE') {
        r.unlink(user)
        return json(r.desk(user, this.env))
      }
      if (method === 'POST') {
        if (!enabled(this.env))
          throw new Problem(409, 'A dedicated Telegram bot has not been configured for this deployment.')
        const pair = r.pair(user)
        return json({
          link: 'https://t.me/' + this.env.TELEGRAM_BOT_USERNAME + '?start=' + pair.code,
          expires: pair.expires,
        })
      }
    }
    throw new Problem(404, 'No matching resource.')
  }
  async fetch(req: Request) {
    const key = req.headers.get('Cookie')?.match(/(?:^|;\s*)layover=([0-9a-f]{48})(?:;|$)/)?.[1]
    const id = key ?? token(24)
    try {
      const res = await this.route(req, await hash(id))
      const path = new URL(req.url).pathname
      if (
        !key &&
        (path === '/api/desk' ||
          (req.method !== 'GET' && (!path.startsWith('/api/checks') || path.endsWith('/watch'))))
      )
        res.headers.append(
          'Set-Cookie',
          'layover=' +
            id +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=15552000' +
            (req.url.startsWith('https:') ? '; Secure' : ''),
        )
      return res
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message }, e.status)
      if (e instanceof z.ZodError)
        return json({ error: 'Some fields were invalid. Check this selection.' }, 400)
      return json({ error: 'Could not complete this request. Please retry.' }, 500)
    }
  }
}

const head = (res: Response) => {
  const h = new Headers(res.headers)
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('Referrer-Policy', 'no-referrer')
  h.set('X-Frame-Options', 'DENY')
  h.set(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'",
  )
  return new Response(res.body, { headers: h, status: res.status })
}
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    // Keep browser-owned watches on the same origin when a link starts with www.
    if (url.hostname === 'www.layover.watch') {
      url.hostname = 'layover.watch'
      url.protocol = 'https:'
      return Response.redirect(url, 308)
    }
    if (url.pathname === '/layover-tour.mp4' || url.pathname === '/layover-demo.mp4') {
      return head(await serveVideo(req, env.ASSETS))
    }
    const desk = env.DESK.getByName('layover-v1')
    if (url.pathname.startsWith('/api/')) return head(await desk.fetch(req))
    const id = url.pathname.split('/')[2]
    const quick = url.pathname.startsWith('/check/') && CHECK_ID.test(id)
    if (quick || (url.pathname.startsWith('/r/') && ID_RE.test(id))) {
      const item = await desk.fetch(
        new URL((quick ? '/api/checks/' : '/api/moves/') + id, url.origin).href,
      )
      const base = await env.ASSETS.fetch(
        new Request(url.origin + '/', { headers: { accept: 'text/html' } }),
      )
      if (item.status === 200) {
        let title: string, detail: string
        if (quick) {
          const check = await item.json<Check>()
          title = check.pool.symbol + ' · Buyer check · Layover'
          detail = checkBrief(check)
        } else {
          const { move } = await item.json<import('../shared/types').Reply>()
          title = move.pool.symbol + ' / ' + move.pool.quote + ' · Layover'
          const t = Number(url.searchParams.get('t'))
          const elapsed =
            url.searchParams.has('t') && move.points.some((p) => p.elapsed === t)
              ? t
              : move.id === 'santa'
                ? 900
                : move.points.at(-1)!.elapsed
          detail = brief(move, elapsed, url.searchParams.get('min') === '5' ? 5 : 0)
        }
        const response = new HTMLRewriter()
          .on('title', {
            element: (el) => {
              el.setInnerContent(title)
            },
          })
          .on('meta[property="og:title"]', {
            element: (el) => {
              el.setAttribute('content', title)
            },
          })
          .on('meta[property="og:description"]', {
            element: (el) => {
              el.setAttribute('content', detail)
            },
          })
          .transform(base)
        response.headers.delete('ETag')
        response.headers.set('Cache-Control', 'no-store')
        return head(response)
      }
      return head(base)
    }
    if (
      url.pathname === '/following' ||
      url.pathname === '/inbox' ||
      url.pathname === '/' ||
      url.pathname.startsWith('/check/')
    ) {
      return head(
        await env.ASSETS.fetch(new Request(url.origin + '/', { headers: { accept: 'text/html' } })),
      )
    }
    return head(await env.ASSETS.fetch(req))
  },
} satisfies ExportedHandler<Env>
