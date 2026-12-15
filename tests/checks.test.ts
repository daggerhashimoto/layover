import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bestPool,
  checkBrief,
  changesText,
  EXAMPLE_FIRST,
  EXAMPLE_SECOND,
  EXAMPLE_CONFIRMED,
  holding,
  summarize,
} from '../src/shared/check'
import { trackEvent } from '../src/server/tracking'
import type { Buyer, Check } from '../src/shared/check'
import type { Print, Tape } from '../src/shared/types'
import { recordedCheck } from '../src/server/records'
import { now, Problem } from '../src/server/common'
import { Checks, chooseSample, groupBuys } from '../src/server/checks'
import { decodeBalances, type Tx } from '../src/server/solana'

const first = recordedCheck(EXAMPLE_FIRST)!
const next = recordedCheck(EXAMPLE_SECOND)!
const { pool } = first
const sample: Buyer = { ...first.buyers[0], before: '9007199254741000', added: '102' }
const base = BigInt(sample.before)
const read = (delta: bigint) => holding(sample, String(base + delta))

test('half is inclusive. Exact atomic values survive a large existing position', () => {
  assert.equal(read(50n).state, 'less')
  assert.equal(read(51n).state, 'half')
  assert.equal(read(-1n).state, 'out')
  assert.equal(read(0n).state, 'out')
  assert.equal(read(1000n).fraction, 1)
  assert.equal(holding(sample, null).state, 'unknown')
  const odd = { ...sample, added: '103' }
  assert.equal(holding(odd, String(base + 51n)).state, 'less')
  assert.equal(holding(odd, String(base + 52n)).state, 'half')
})

test('two recorded finalized reads, five minutes apart, hide two changes behind the same total', () => {
  assert.deepEqual(first.current, next.previous)
  assert.equal(next.current.at - first.current.at, 300)
  assert.ok(next.current.slot > first.current.slot)
  const s = summarize(next)
  assert.equal(summarize(first).kept, 6)
  assert.deepEqual([s.kept, s.total, s.fell, s.recovered, s.comparable], [6, 10, 1, 1, 10])
  assert.deepEqual(
    s.changes.map((x) => [first.buyers.findIndex((b) => b.account === x.buyer.account) + 1, x.up]),
    [
      [6, false],
      [7, true],
    ],
  )
  assert.match(changesText({ ...s, comparable: s.comparable! }), /1 fell below half/)
  assert.equal(Math.round(100 * s.share!), 66)
  assert.equal(Math.round(100 * s.rest!), 38)
  assert.equal(s.largest, 6)
})

test('unreadable accounts stay in the sample, do not trigger a crossover and block aggregate size', () => {
  const partial = structuredClone(next)
  partial.current.balances[5] = null
  partial.previous!.balances[6] = null
  const s = summarize(partial)
  assert.deepEqual([s.comparable, s.unknown, s.total, s.fell, s.recovered], [8, 1, 10, 0, 0])
  assert.equal(s.share, null)
  assert.equal(s.rest, null)
  const missing = structuredClone(first)
  missing.current.quote = first.buys.at(-1)!
  assert.equal(summarize(missing).priceChange, null)
})

test('the third public reading reproduces the actual fifteen-minute inbox event', () => {
  const confirmed = recordedCheck(EXAMPLE_CONFIRMED)!
  assert.equal(confirmed.current.at - first.current.at, 900)
  assert.equal(trackEvent(first, first, next, false), undefined)
  const alert = trackEvent(first, next, confirmed, false)
  assert.equal(alert?.kind, 'shift')
  assert.match(alert!.text, /16% → 66%/)
  assert.match(checkBrief(confirmed), /Same count, different buyers/)
  const s = summarize(confirmed)
  assert.equal(s.priorShare, summarize(first).share)
  assert.equal(s.dollars[5].toFixed(2), '0.20')
  assert.equal(s.dollars[6].toFixed(2), '134.52')
})

test('one buyer adding more tokens cannot cover another buyer falling to zero', () => {
  const check: Check = {
    ...first,
    buyers: first.buyers.slice(0, 2).map((b) => ({ ...b, added: '100', before: '200' })),
    current: { ...first.current, balances: ['9000', '0'] },
  }
  assert.equal(summarize(check).share, 0.5)
})

test('getMultipleAccounts distinguishes absent accounts, incorrect owners, mints, programs and stale reads', () => {
  const program = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
  const info = {
    owner: sample.owner,
    mint: pool.mint,
    tokenAmount: { amount: '18446744073709551615', decimals: sample.decimals },
  }
  function entry(value: unknown = info, owner = program) {
    return { owner, data: { parsed: { type: 'account', info: value } } }
  }
  const values = [
    entry(),
    null,
    entry({ ...info, owner: 'someone else' }),
    entry({ ...info, mint: 'other' }),
    entry(info, 'untrusted'),
    entry({ ...info, tokenAmount: { ...info.tokenAmount, decimals: 5 } }),
    entry({}),
    entry(info, 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'),
  ]
  const raw = { context: { slot: 12 }, value: values }
  const buyers = values.map(() => sample)
  assert.deepEqual(decodeBalances(raw, buyers, pool.mint, 12), {
    slot: 12,
    balances: [info.tokenAmount.amount, '0', null, null, null, null, null, info.tokenAmount.amount],
  })
  assert.throws(() => decodeBalances(raw, buyers, pool.mint, 13), /complete balance/)
  assert.throws(() => decodeBalances(raw, buyers.slice(1), pool.mint, 12), /complete balance/)
})

const stamp = now()
const prints = (n: number, ago = 1400): Print[] =>
  Array.from({ length: n }, (_, i) => ({
    sig: 'sig' + i,
    side: 'buy',
    slot: 1000 + i,
    time: stamp - ago + 40 * i,
    price: 1 + i,
    usd: 10,
  }))
const tape = (trades: Print[], clipped = false): Tape => ({
  trades,
  pool,
  clipped,
  source: 'GeckoTerminal',
  fetched: stamp,
})
const tx = (p: Print, buyer = first.buyers[0]): Tx => ({
  slot: p.slot,
  sig: p.sig,
  time: p.time,
  signers: [buyer.owner],
  keys: [pool.address, buyer.account],
  balances: {
    [buyer.account]: { mint: pool.mint, owner: buyer.owner, pre: '200', post: '300', decimals: 6 },
  },
  transfers: [],
})

test('a mint picks the deepest exact match while a pasted pool always wins', () => {
  const deep = { ...pool, liquidity: pool.liquidity + 1, address: 'deep' }
  const wrong = { ...deep, address: 'other', mint: 'wrong', liquidity: deep.liquidity * 2 }
  assert.equal(bestPool([pool, wrong, deep], pool.mint), deep)
  assert.equal(bestPool([pool, wrong, deep], pool.address), pool)
  assert.equal(bestPool([wrong], 'missing'), undefined)
})

test('settled buys prefer a 15-minute anchor, then the oldest complete group for a young tape', () => {
  const all = prints(22)
  assert.deepEqual(chooseSample(tape(all), stamp), all.slice(3, 13))
  const recent = prints(16, 650)
  assert.deepEqual(chooseSample(tape(recent), stamp), recent.slice(0, 10))
  const few = prints(9, 310)
  assert.deepEqual(chooseSample(tape(few), stamp), few.slice(2, 7))
  assert.throws(() => chooseSample(tape(prints(5, 130)), stamp), /Fewer than five/)
  assert.throws(() => chooseSample(tape(prints(10, 99999)), stamp), /Fewer than five/)
  assert.throws(() => chooseSample(tape(prints(10).map((p) => ({ ...p, side: 'sell' }))), stamp))
})

test('repeated buyers use a single baseline and sum all verified credits', () => {
  const [a, b] = prints(2)
  const grouped = groupBuys(pool, [a, b], [tx(a), tx(b)])
  assert.equal(grouped.buyers.length, 1)
  assert.equal(grouped.buyers[0].before, '200')
  assert.equal(grouped.buyers[0].added, '200')
  const sameSlot = { ...b, slot: a.slot }
  const other = { ...first.buyers[0], account: first.buyers[1].account }
  const swapped = { ...first.buyers[0], owner: first.buyers[1].owner }
  for (const sample of [
    groupBuys(pool, [a, sameSlot], [tx(a), tx(sameSlot)]),
    groupBuys(pool, [a, b], [tx(a), tx(b, other)]),
    groupBuys(pool, [a, b], [tx(a), tx(b, swapped)]),
  ]) {
    assert.equal(sample.buyers.length, 0)
    assert.ok(sample.buys.every((b) => b.outcome === 'unclear'))
  }
})

function setup() {
  const values = new Map<string, unknown>()
  const cache = {
    get<T>(key: string) {
      return values.get(key) as T | undefined
    },
    put(key: string, value: unknown) {
      values.set(key, value)
    },
    limit() {},
  }
  const trades = prints(18)
  let calls = 0,
    reads = 0,
    archives = 0
  const market = {
    async tape() {
      return tape(trades)
    },
    async at() {
      archives++
      return tape(trades)
    },
  }
  const rpc = {
    async transaction(sig: string): Promise<Tx | null> {
      calls++
      const i = trades.findIndex((p) => p.sig === sig)
      return tx(trades[i], first.buyers[i % 10])
    },
    async balances(buyers: Buyer[], mint: string, minSlot: number) {
      assert.equal(mint, pool.mint)
      reads++
      return { slot: minSlot + 100, balances: buyers.map(() => '300') }
    },
  }
  const checks = new Checks(cache, market, rpc, true)
  return { checks, market, rpc, counts: () => [calls, reads, archives] }
}

test('concurrent lookups share work and rechecks read exactly the saved accounts even without a price', async () => {
  const { checks, market, counts } = setup()
  const [a, b] = await Promise.all([checks.run(pool.address, 'u'), checks.run(pool.address, 'v')])
  assert.deepEqual(a, b)
  assert.equal(a.id, a.group)
  assert.deepEqual(counts(), [10, 1, 0])
  assert.equal((await checks.run(pool.address, 'w')).id, a.id)
  market.tape = async () => {
    throw new Problem(503, 'trade feed unavailable')
  }
  const later = await checks.run(pool.address, 'v', a)
  assert.deepEqual(counts(), [10, 2, 0])
  assert.equal(later.group, a.id)
  assert.notEqual(later.id, a.id)
  assert.deepEqual(later.buyers, a.buyers)
  assert.deepEqual(later.previous, a.current)
  assert.equal(later.current.quote, null)
  assert.deepEqual(checks.get(a.id), a)
  assert.throws(() => checks.get('missing'), /expired/)
})

test('busy pools can recover an older sample. Failed lookups never poison a retry', async () => {
  const { checks, market, rpc, counts } = setup()
  market.tape = async () => tape(prints(10, 580), true)
  const reader = rpc.transaction
  rpc.transaction = async () => {
    throw new Problem(503, 'try again')
  }
  await assert.rejects(checks.run(pool.address, 'u'), /try again/)
  rpc.transaction = reader
  const done = await checks.run(pool.address, 'u')
  assert.ok(done.buys.at(-1)!.time <= stamp - 900)
  assert.deepEqual(counts(), [10, 1, 2])
})
