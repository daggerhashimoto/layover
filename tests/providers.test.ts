import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rpc } from '../src/server/solana'
import { Market } from '../src/server/market'
import { observations } from '../src/server/window'
import { pin, prepare } from '../src/server/pipeline'
import { recording } from '../src/server/records'
import route from './fixtures/route.json'

const m = recording('santa')!
const memory = () => {
  const facts = new Map<string, unknown>()
  return {
    get: <T>(key: string) => facts.get(key) as T | undefined,
    put: (key: string, value: unknown) => facts.set(key, value),
  }
}
test('default read can switch providers, but a configured RPC is never disclosed to a fallback', async (t) => {
  const seen: string[] = []
  const custom = 'https://example.test/private_rpc'
  t.mock.method(globalThis, 'fetch', async (value: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body))
    assert.equal(request.method, 'getTransaction')
    assert.equal(request.params[0], m.anchorSig)
    assert.equal(request.params[1].commitment, 'finalized')
    assert.equal(request.params[1].maxSupportedTransactionVersion, 1)
    seen.push(value)
    if (seen.length === 1 || value === custom)
      return new Response('', { status: 429, headers: { 'retry-after': '60' } })
    return Response.json({ result: route })
  })
  const first = await new Rpc({}).transaction(m.anchorSig)
  assert.equal(first?.slot, m.slot)
  assert.equal(seen.length, 2)
  const dedicated = new Rpc({ SOLANA_RPC_URL: custom })
  await assert.rejects(dedicated.transaction(m.anchorSig), /429/)
  await assert.rejects(dedicated.transaction(m.anchorSig), /cooling down/)
  assert.deepEqual(seen.slice(2), [custom])
})
test('the Pro budget is checked before fetch and the public endpoint never gets the Pro header', async (t) => {
  const cfg = { COINGECKO_API_KEY: 'test-only', PRO_CALLS_PER_DAY: '1' }
  const market = new Market(cfg, memory())
  const seen: string[] = []
  t.mock.method(globalThis, 'fetch', async (value: string, info: RequestInit) => {
    const headers = new Headers(info.headers)
    const url = new URL(value)
    seen.push(url.hostname)
    assert.equal(url.searchParams.has('x-cg-pro-api-key'), false)
    assert.equal(headers.get('x-cg-pro-api-key'), seen.length === 1 ? 'test-only' : null)
    return Response.json({ data: [] })
  })
  assert.equal((await market.search('one')).source, 'CoinGecko Pro')
  assert.equal((await market.search('one')).source, 'CoinGecko Pro')
  assert.equal((await market.search('two')).source, 'GeckoTerminal')
  await assert.rejects(market.range(m.pool, m.at, m.at + 300), /range access/)
  assert.deepEqual(seen, ['pro-api.coingecko.com', 'api.geckoterminal.com'])
})
test('an independently checked quiet day carries the price with its actual timestamp and signature', async () => {
  const tape = {
    pool: m.pool,
    source: m.source,
    trades: m.original,
    clipped: true,
    until: m.at,
    fetched: m.at + 86500,
  }
  const seed = pin(
    'example',
    tape,
    { pool: m.pool.address, size: 13, sig: m.anchorSig, time: m.at },
    tape.fetched,
  )
  const full = await observations(seed, tape, tape.fetched, async () => ({ trades: [], clipped: false }))
  const move = prepare(seed, full, tape.fetched)
  assert.equal(move.gap, false)
  assert.equal(move.points.length, 11)
  assert.equal(move.points.at(-1)!.priceTime, m.at)
  assert.equal(move.points.at(-1)!.priceSig, m.anchorSig)
  assert.equal(move.later.length, 0)
  const missing = prepare(seed, { ...tape, trades: [] }, tape.fetched)
  assert.equal(missing.gap, true)
})
