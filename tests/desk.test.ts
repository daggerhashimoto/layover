import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { Repository } from '../src/server/repository'
import { recording } from '../src/server/records'
import { now } from '../src/server/common'
import { enabled, reply, deliver } from '../src/server/telegram'
import type { BotOps } from '../src/server/telegram'
import type { Move } from '../src/shared/types'
const repo = () => {
  const db = new DatabaseSync(':memory:')
  return new Repository({
    exec(sql: string, ...args: (number | string | null)[]) {
      if (sql.trimStart().startsWith('CREATE')) {
        db.exec(sql)
        return
      }
      const statement = db.prepare(sql)
      if (sql.trimStart().startsWith('SELECT') || sql.includes('RETURNING')) {
        const rows = statement.all(...args)
        return { toArray: () => rows }
      }
      return { rowsWritten: statement.run(...args).changes }
    },
  } as unknown as SqlStorage)
}
const start = () => {
  const r = repo(),
    m = structuredClone(recording('santa')!)
  const offset = now() - 60 - m.at
  m.id = 'a12345678901234567890123'
  m.at += offset
  m.recorded = false
  for (const a of m.accounts) {
    a.entry += offset
    for (const s of a.steps) s.time += offset
  }
  for (const b of m.original.concat(m.later)) b.time += offset
  const initial: Move = { ...m, points: [m.points[0]] }
  r.queue(initial)
  r.finish(initial)
  return { r, m }
}
const prefs = { min: 0, mode: 'change' as const }
test('anonymous inboxes and subscription rules stay isolated, while the receipt is shared', () => {
  const { r, m } = start()
  r.subscribe('Ada', m.id, prefs)
  assert.ok(r.ticket(m.id).due)
  assert.equal(r.list('Ada').length, 1)
  assert.deepEqual(r.list('Alan'), [])
  const code = r.pair('Ada').code
  assert.equal(r.link(code, '123'), true)
  const sent = r.finish(m)
  assert.equal(sent[0].chat, '123')
  assert.equal(sent[0].item.elapsed, 900)
  assert.equal(r.desk('Ada', {}).messages.length, 2)
  assert.deepEqual(r.desk('Alan', {}).messages, [])
  assert.deepEqual(r.finish(m), [])
  r.subscribe('Alan', m.id, { min: 5, mode: 'departure' })
  assert.equal(r.list('Ada')[0].original, 13)
  assert.equal(r.list('Alan')[0].original, 5)
  assert.equal(r.desk('Alan', {}).telegram.linked, false)
  r.clear('Ada')
  assert.equal(r.desk('Ada', {}).messages.length, 0)
  assert.equal(r.chat('Ada'), undefined)
  assert.equal(r.list('Alan').length, 1)
  assert.ok(r.ticket(m.id).due)
  r.unsubscribe('Alan', m.id)
  assert.equal(r.ticket(m.id).due, null)
  assert.equal(r.receipt(m.id)?.id, m.id)
})
test('recordings never schedule alerts or write retrospective changes', () => {
  const { r, m } = start()
  r.subscribe('u', 'santa', prefs)
  assert.equal(r.list('u')[0].next, null)
  r.finish(m)
  r.subscribe('u', m.id, prefs)
  r.finish(m)
  assert.deepEqual(r.desk('u', {}).messages, [])
  assert.throws(() => r.subscribe('u', 'oops', prefs))
})
test('follow during verification, then see a finished receipt without repinning', () => {
  const { r, m } = start()
  const job = { ...m, id: 'b'.repeat(24) }
  r.queue(job)
  r.subscribe('watcher', job.id, prefs, true)
  assert.equal(r.desk('watcher', {}).pending?.[0].symbol, job.pool.symbol)
  assert.equal(r.desk('watcher', {}).watches.length, 0)
  assert.deepEqual(r.desk('other', {}).pending, [])
  r.finish(job)
  assert.deepEqual(r.desk('watcher', {}).pending, [])
  assert.equal(r.desk('watcher', {}).watches[0].id, job.id)
})
test('source comparison is private, always uses +15m with no floor and skips incomplete checks', () => {
  const { r, m } = start()
  r.subscribe('Ada', m.id, { ...prefs, min: 5, sourceLabel: ' Morning  scan ' })
  r.subscribe('Bea', m.id, prefs)
  assert.equal(r.list('Ada')[0].comparison, 'waiting')
  r.finish(m)
  const a = r.list('Ada')[0]
  assert.equal(a.sourceLabel, 'Morning scan')
  assert.equal(a.original, 5)
  assert.deepEqual(a.comparison, { original: 13, retained: 4, later: 9 })
  assert.equal(r.list('Bea')[0].comparison, undefined)
  assert.doesNotMatch(
    JSON.stringify([r.receipt(m.id), r.desk('Bea', {}), r.desk('Ada', {}).messages]),
    /Morning/,
  )
  m.points.find((p) => p.elapsed === 900)!.gap = true
  r.finish(m)
  assert.equal(r.list('Ada')[0].comparison, 'incomplete')
  r.subscribe('Ada', m.id, { ...prefs, sourceLabel: '' })
  assert.equal(r.list('Ada')[0].sourceLabel, undefined)
  r.subscribe('Ada', m.id, { ...prefs, sourceLabel: 'personal' })
  r.unsubscribe('Ada', m.id)
  assert.equal(r.rows('SELECT * FROM labels').length, 0)
})
test('limits, pairing expiry and single-use semantics', () => {
  const r = repo()
  r.limit('one', 1, 100)
  assert.throws(() => r.limit('one', 1, 100), /Too many requests/)
  const pair = r.pair('a')
  assert.equal(r.link(pair.code, '1'), true)
  assert.equal(r.link(pair.code, '2'), false)
  const expired = r.pair('a')
  r.run('UPDATE pairs SET expires=0')
  assert.equal(r.link(expired.code, '2'), false)
  assert.equal(r.user('1'), 'a')
  r.unlink('a')
  assert.equal(r.user('1'), undefined)
})
test('private commands, opt-in Telegram, and no chat replay or group delivery', async () => {
  const { m, r } = start()
  const opt = r.pair('me')
  const config = {
    PUBLIC_ORIGIN: 'https://example.test',
    TELEGRAM_BOT_USERNAME: 'examplebot',
    TELEGRAM_BOT_TOKEN: 'test-only',
    TELEGRAM_WEBHOOK_SECRET: 'X'.repeat(30),
  }
  const ops: BotOps = {
    link: (key, chat) => r.link(key, chat),
    list: (chat) => (r.user(chat) ? r.list('me') : undefined),
    watch: async (chat, key) => {
      assert.equal(key, m.pool.mint)
      r.subscribe(r.user(chat)!, m.id, prefs)
      return m.id
    },
    stop: (chat, id) => r.unsubscribe(r.user(chat)!, id),
    unlink: (chat) => r.unlink(r.user(chat)!),
  }
  const command = (text: string, type = 'private', sender = 41) =>
    reply(
      {
        update_id: 12,
        message: {
          from: { id: sender, is_bot: false },
          chat: { type, id: 41 },
          text,
        },
      },
      ops,
      config.PUBLIC_ORIGIN,
    )
  assert.equal(enabled({}), false)
  assert.equal(enabled(config), true)
  assert.equal(await command('/start ' + opt.code, 'group'), undefined)
  assert.equal(await command('/start ' + opt.code, 'private', 99), undefined)
  assert.match((await command('/start ' + opt.code))!.text, /connected/)
  assert.match((await command('/start ' + opt.code))!.text, /expired/)
  assert.match((await command('/watch ' + m.pool.mint))!.text, /Following/)
  assert.equal((await command('/list'))?.text.includes(m.id), true)
  assert.match((await command('a call ' + m.pool.mint + ' private data'))!.text, /Choose the pool/)
  assert.doesNotMatch((await command('a call ' + m.pool.mint + ' private data'))!.text, /private data/)
  assert.match((await command('/stop ' + m.id))!.text, /Stopped/)
  assert.match((await command('/unlink'))!.text, /disconnected/)
  assert.equal(r.chat('me'), undefined)
  const original = globalThis.fetch
  let dispatched = 0
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(String(input), 'https://api.telegram.org/bottest-only/sendMessage')
      const v = JSON.parse(String(init?.body))
      assert.equal(v.chat_id, '41')
      assert.equal(v.text, 'Test message')
      dispatched++
      return Response.json({ ok: true })
    }) as typeof fetch
    assert.equal(await deliver(config, { chat: '41', text: 'Test message' }), true)
    assert.equal(await deliver({}, { chat: '41', text: 'Test message' }), false)
    assert.equal(dispatched, 1)
  } finally {
    globalThis.fetch = original
  }
})
