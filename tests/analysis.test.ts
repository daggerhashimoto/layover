import { test } from 'node:test'
import assert from 'node:assert/strict'
import { view, signals, brief, difference } from '../src/shared/analysis'
import { recording } from '../src/server/records'
import { capture, captureAt } from '../src/server/capture'
import { pin, prepare, resolve } from '../src/server/pipeline'
import { compactTx, selectBuyer } from '../src/server/solana'
import type { Tx } from '../src/server/solana'
import { identifier } from '../src/shared/lookup'
import { parsePrints } from '../src/server/market'
import { observations } from '../src/server/window'
import type { Move, Tape } from '../src/shared/types'
import route from './fixtures/route.json'
import pass from './fixtures/pass.json'
import two from './fixtures/two.json'

const santa = recording('santa')!
const trump = recording('trump')!
const penguin = recording('penguin')!
const tape: Tape = {
  pool: santa.pool,
  trades: [...santa.original, ...santa.later],
  source: 'GeckoTerminal',
  fetched: santa.at + 1260,
  clipped: false,
}
const input = { pool: santa.pool.address, sig: santa.anchorSig, time: santa.at, size: 13 }
const m = pin('example', tape, input, santa.at + 1200)
const prefs = { min: 0, mode: 'change' as const }

test('reproduces both recorded investigations without future membership leaking into earlier views', () => {
  assert.deepEqual(
    santa.points.map((p) => {
      const r = view(santa, p.elapsed)
      return [r.kept.length, r.joined.length, r.accounts.length, r.after.length]
    }),
    [
      [13, 0, 13, 0],
      [11, 4, 17, 5],
      [6, 9, 24, 17],
      [4, 9, 25, 25],
      [4, 9, 26, 31],
      [2, 8, 26, 32],
      [2, 7, 26, 32],
    ],
  )
  assert.deepEqual(
    trump.points.map((p) => view(trump, p.elapsed).kept.length),
    [1, 0, 1, 1, 0],
  )
  assert.equal(view(santa, 720).point.elapsed, 600)
  assert.equal(view(trump, 0).first.length, 1)
  assert.equal(view(trump, 0).unverified, 0)
})
test('largest exclusion holds the buyer fixed and filters at the alert price', () => {
  const r = view(santa, 900)
  assert.equal(r.top.first, santa.anchorSig)
  assert.equal(r.priceChange?.toFixed(1), '10.2')
  assert.equal(r.all.rate?.toFixed(1), '4.4')
  assert.equal(r.rest.rate?.toFixed(1), '-68.1')
  const f = view(santa, 900, 5)
  assert.deepEqual([f.first.length, f.kept.length, f.joined.length], [5, 3, 5])
  assert.equal(f.rest.rate?.toFixed(1), '-65.7')
  assert.match(brief(santa, 900), /−68.1%/)
  assert.equal(view(santa, 900, 1000).rest.rate, null)
})
test('full-day reconstruction distinguishes a return from continuous qualification', () => {
  assert.equal(penguin.points.length, 11)
  const a = view(penguin, 3600),
    b = view(penguin, 7200),
    c = view(penguin, 86400)
  assert.equal(a.kept.length, 5)
  assert.equal(b.kept.length, 9)
  assert.equal(b.returned.length, 4)
  assert.equal(b.history(b.returned[0]).at(-1)?.stage, 'above')
  assert.ok(b.returned.every((buyer) => a.left.includes(buyer)))
  assert.equal(c.kept.length, 4)
  assert.equal(c.incomplete, false)
  assert.equal(c.priceChange?.toFixed(1), '-50.9')
  assert.equal(c.point.elapsed, 86400)
})
test('persistence is required, and each signal kind can appear only once', () => {
  const a = signals(santa, { ...prefs, mode: 'departure' })
  assert.deepEqual(
    a.map((e) => e.elapsed),
    [900],
  )
  assert.equal(signals({ ...santa, points: santa.points.slice(0, 3) }, prefs).length, 0)
  assert.deepEqual(
    signals(santa, { min: 5, mode: 'departure' }).map((x) => x.elapsed),
    [3600],
  )
  assert.equal(signals(trump, prefs).length, 0)
  assert.deepEqual(
    signals(santa, { ...prefs, mode: 'arrival' }).map((x) => x.elapsed),
    [900],
  )
  assert.deepEqual(
    signals(santa, prefs).map((x) => x.kind),
    ['departure', 'arrival'],
  )
})
test('the TWO inbox alert counts the same 25 accounts at both checks, then stays quiet', () => {
  const move = two as Move
  const early = view(move, 300)
  const later = view(move, 600)
  assert.equal(early.first.length, 7)
  assert.equal(early.joined.length, 26)
  const accounts = new Set(early.joined.map((account) => account.account))
  assert.equal(later.joined.filter((account) => accounts.has(account.account)).length, 25)
  assert.deepEqual(signals({ ...move, points: move.points.slice(0, 2) }, prefs), [])
  assert.deepEqual(
    signals(move, prefs).map(({ kind, elapsed, title }) => [kind, elapsed, title]),
    [['arrival', 600, '25 later accounts qualified twice in a row']],
  )
})
test('missing data suppresses alerts instead of counting an unknown as an exit', () => {
  const broken = structuredClone({ ...santa, points: santa.points.slice(0, 5) })
  view(broken, 900).top.missing.push(900)
  const r = view(broken, 900)
  assert.equal(r.missing, 1)
  assert.equal(r.left.length, 9)
  assert.equal(r.all.valid, false)
  assert.equal(signals(broken, prefs).length, 0)
  const gap = structuredClone({ ...santa, points: santa.points.slice(0, 5) })
  gap.points[3].gap = true
  assert.equal(signals(gap, prefs).length, 0)
})
test('one atomic unit remains visible above JS safe integer range', () => {
  const a = structuredClone(santa.accounts[0])
  a.start = '90071992547409920'
  a.steps[0].post = '90071992547409921'
  assert.equal(difference(a, santa.at, 6), 0.000001)
})
test('real Solana router output reaches a signer, real pass-through does not', () => {
  for (const [raw, move, outcome] of [
    [route, santa, 'route'],
    [pass, trump, 'pass'],
  ] as const) {
    const p = move.original.find((b) => b.outcome === outcome)!
    const tx = compactTx(raw, p.sig)
    assert.ok(tx)
    const classified = selectBuyer(tx, move.pool, p)
    assert.equal(classified.outcome, outcome)
    assert.equal(classified.account, p.account)
    assert.equal(classified.gain, p.gain)
    assert.equal(compactTx(raw, 'wrong'), null)
    assert.equal(selectBuyer(tx, move.pool, { ...p, slot: 1 }).outcome, 'unclear')
  }
})
test('same-token mixed recipients stay unresolved', () => {
  const r = santa.original.at(-1)!
  const tx = compactTx(route, r.sig)!
  tx.signers.push('second')
  tx.balances.extra = { owner: 'second', mint: santa.pool.mint, pre: '0', post: '2', decimals: 6 }
  assert.equal(selectBuyer(tx, santa.pool, r).outcome, 'unclear')
})
test('a missing rolling feed interval cannot be labeled complete', () => {
  const fresh = { ...tape, trades: tape.trades.slice(-8), clipped: true }
  const prepared = prepare(m, fresh, santa.at + 1260)
  assert.equal(prepared.points[0].gap, false)
  assert.equal(prepared.points.at(-1)?.gap, true)
  assert.throws(() => pin('m', fresh, input, santa.at + 1260))
  assert.throws(() => pin('m', tape, input, santa.at + 40))
})
test('an alert pinned in an archive requires later trades and independent checkpoint prices', async () => {
  const archive = { ...tape, trades: santa.original, until: santa.at, clipped: true }
  const used: number[][] = []
  const window = await observations(m, archive, santa.at + 960, async (from, to) => {
    used.push([from, to])
    return { trades: santa.later.filter((q) => q.time >= from && q.time <= to), clipped: false }
  })
  const move = prepare(m, window, santa.at + 960)
  assert.equal(move.later.length, 25)
  assert.deepEqual(
    used.map((pair) => pair.map((x) => x - santa.at)),
    [
      [0, 300],
      [301, 600],
      [601, 900],
    ],
  )
  assert.equal(move.points[2].priceSig, santa.later[16].sig)
  assert.equal(move.points.at(-1)?.gap, false)
  assert.notEqual(move.points.at(-1)?.price, m.price)
})
test('overflow pages preserve the earliest later buys and the last checkpoint price', async () => {
  const busy = Array.from({ length: 600 }, (_, i) => ({
    ...santa.later[0],
    time: m.at + Math.floor(i / 2) + 1,
    slot: m.slot + i + 1,
    sig: 's' + i,
  }))
  const window = await observations(m, tape, m.at + 360, async (from, to) => {
    const rows = busy.filter((q) => q.time >= from && q.time <= to)
    return { trades: rows.slice(-300), clipped: rows.length > 300 }
  })
  const result = prepare(m, window, m.at + 360)
  assert.equal(result.saturated, true)
  assert.equal(result.later[0].sig, 's0')
  assert.equal(result.later.at(-1)?.sig, 's31')
  assert.equal(result.points.at(-1)?.priceSig, 's599')
  await assert.rejects(
    observations(m, tape, m.at + 360, async () => ({ clipped: true, trades: [] })),
    /overflowed/,
  )
})
test('a saved capture survives a rolling window and caps only after the 32nd subsequent buy', () => {
  const early = tape.trades.filter((t) => t.time <= santa.at + 1200)
  const extra = [1, 2, 3].map((n) => ({
    ...early.at(-1)!,
    sig: 'more' + n,
    slot: early.at(-1)!.slot + n,
    time: santa.at + 1170 + n,
  }))
  const total = { ...tape, trades: early.concat(extra) }
  const full = capture(m, total)
  const newFeed = { ...total, trades: total.trades.slice(-4), clipped: true }
  const next = capture(m, newFeed, full)
  assert.equal(next.gapAt, null)
  assert.equal(captureAt(m, next), null)
  const prepared = prepare(m, newFeed, santa.at + 1260, next)
  assert.equal(prepared.saturated, true)
  assert.equal(prepared.later.length, 32)
  assert.equal(prepared.later[0].sig, santa.later[0].sig)
  assert.equal(prepared.points.at(-1)?.gap, false)
  assert.equal(prepare(m, total, santa.at + 80, full).later.length, 0)
})
test('resolve stages preserve the pinned buys despite retries', () => {
  const seed = prepare(m, tape, santa.at + 60)
  const todo = resolve(seed, { history: () => undefined, tx: () => undefined })
  assert.ok('calls' in todo)
  assert.equal(todo.calls.length, 13)
  assert.equal(todo.phase, 'Reading buy transactions')
  const tx = compactTx(route, santa.anchorSig)!
  const partial = resolve(seed, {
    history: () => undefined,
    tx: (s) => (s === santa.anchorSig ? tx : null),
  })
  assert.ok('calls' in partial)
  assert.deepEqual(partial.calls, [{ kind: 'history', key: view(santa, 0).top.account }])
  const done = resolve(seed, {
    history: () => ({ entries: [], clipped: true }),
    tx: (s) => (s === santa.anchorSig ? tx : null),
  })
  assert.ok('accounts' in done)
  assert.equal(view(done, 0).first.length, 0)
  assert.equal(view(done, 0).unverified, 12)
})
test('later signer baseline includes sales between alert and first sampled buy', () => {
  const original = santa.original.at(-1)!
  const account = view(santa, 0).top
  const initial = compactTx(route, original.sig)!
  const other = {
    ...original,
    sig: 'later',
    slot: santa.slot + 7,
    time: santa.at + 10,
    outcome: 'pending' as const,
  }
  const accountKey = 'later-token'
  const synthetic = (sig: string, pre: string, post: string, time: number, slot: number): Tx => ({
    sig,
    time,
    slot,
    signers: ['new'],
    keys: [m.pool.address, accountKey],
    transfers: [],
    balances: { [accountKey]: { owner: 'new', mint: m.pool.mint, pre, post, decimals: 6 } },
  })
  const txs: Record<string, Tx> = {
    [original.sig]: initial,
    sale: synthetic('sale', '500', '0', santa.at + 3, santa.slot + 1),
    later: synthetic('later', '0', '120', other.time, other.slot),
  }
  const seed = { ...prepare(m, tape, santa.at + 360), original: [original], later: [other] }
  const result = resolve(seed, {
    tx: (s) => txs[s],
    history: (key) => ({
      clipped: false,
      entries: (key === account.account ? [initial] : [txs.later, txs.sale]).map((q) => ({
        signature: q.sig,
        blockTime: q.time,
        slot: q.slot,
        err: null,
      })),
    }),
  })
  assert.ok('accounts' in result)
  assert.equal(result.accounts[1].start, '500')
  assert.equal(view(result, 300).joined.length, 0)
})
test('a split print is counted once, and unrelated mints are ignored', () => {
  const row = {
    attributes: {
      kind: 'buy',
      block_timestamp: new Date(m.at * 1000).toISOString(),
      block_number: m.slot,
      to_token_address: m.pool.mint,
      from_token_address: 'other',
      price_to_in_usd: '1',
      volume_in_usd: '2',
      tx_hash: m.anchorSig,
    },
  }
  const b = parsePrints(
    { data: [row, row, { attributes: { ...row.attributes, to_token_address: 'other' } }] },
    m.pool,
  )
  assert.equal(b.trades.length, 1)
  assert.equal(b.trades[0].usd, 4)
})
test('only send chain identifiers and symbols for search', () => {
  assert.equal(identifier('pers0nal message 🚀 ' + santa.pool.mint + ' user chat'), santa.pool.mint)
  assert.equal(identifier('https://solscan.io/tx/' + santa.anchorSig + '?c=abc'), santa.anchorSig)
  assert.equal(identifier('https://t.me/privatemessage/018'), null)
  assert.equal(identifier('$BONK'), 'BONK')
})
