import { z } from 'zod'
import { POOL_RE, SIG_RE } from '../shared/types'
import type { Step, Buy, Print, Pool } from '../shared/types'
import type { Buyer } from '../shared/check'
import { Problem, sleep } from './common'
import type { Config } from './common'
import type { Market } from './market'

const balance = z.object({
  accountIndex: z.number().int(),
  mint: z.string(),
  owner: z.string().optional(),
  uiTokenAmount: z.object({
    amount: z.string().regex(/^\d+$/),
    decimals: z.number().int().min(0).max(255),
  }),
})
const ix = z.object({ program: z.string().optional(), parsed: z.unknown().optional() })
const transaction = z.object({
  slot: z.number().int(),
  blockTime: z.number().int(),
  transaction: z.object({
    signatures: z.array(z.string()),
    message: z.object({
      accountKeys: z.array(z.object({ pubkey: z.string(), signer: z.boolean() })),
      instructions: z.array(ix),
    }),
  }),
  meta: z.object({
    err: z.null(),
    preTokenBalances: z.array(balance),
    postTokenBalances: z.array(balance),
    innerInstructions: z.array(z.object({ index: z.number(), instructions: z.array(ix) })).nullish(),
  }),
})
const row = z.object({
  signature: z.string().regex(SIG_RE),
  slot: z.number().int(),
  blockTime: z.number().int().nullable(),
  err: z.unknown(),
})
export type HistoryRow = z.infer<typeof row>
export type History = { entries: HistoryRow[]; clipped: boolean }
export type TokenBalance = {
  owner: string
  mint: string
  decimals: number
  pre: string
  post: string
  invalid?: boolean
}
export type Tx = {
  slot: number
  time: number
  sig: string
  signers: string[]
  keys: string[]
  balances: Record<string, TokenBalance>
  transfers: { from: string; to: string }[]
}
export function compactTx(raw: unknown, sig: string): Tx | null {
  const parsed = transaction.safeParse(raw)
  if (!parsed.success || parsed.data.transaction.signatures[0] !== sig) return null
  const t = parsed.data,
    msg = t.transaction.message
  const tx: Tx = {
    sig,
    slot: t.slot,
    time: t.blockTime,
    signers: msg.accountKeys.filter((k) => k.signer).map((k) => k.pubkey),
    keys: msg.accountKeys.map((k) => k.pubkey),
    balances: {},
    transfers: [],
  }
  const closed = new Set<string>()
  const instructions = msg.instructions.flatMap((ins, i) => [
    ins,
    ...(t.meta.innerInstructions?.find((r) => r.index === i)?.instructions ?? []),
  ])
  for (const instruction of instructions) {
    if (instruction.program !== 'spl-token' && instruction.program !== 'spl-token-2022') continue
    const data = instruction.parsed as
      { type?: string; info?: { source?: string; destination?: string; account?: string } } | undefined
    if (data?.type === 'closeAccount' && data.info?.account) closed.add(data.info.account)
    if (
      (data?.type === 'transfer' || data?.type === 'transferChecked') &&
      data.info?.source &&
      data.info.destination
    )
      tx.transfers.push({ from: data.info.source, to: data.info.destination })
  }
  const after = new Set(t.meta.postTokenBalances.map((e) => e.accountIndex))
  for (const [side, entries] of [
    ['pre', t.meta.preTokenBalances],
    ['post', t.meta.postTokenBalances],
  ] as const) {
    for (const v of entries) {
      const name = tx.keys[v.accountIndex]
      if (!name || !POOL_RE.test(name)) return null
      const owner = v.owner ?? ''
      const item = (tx.balances[name] ??= {
        owner,
        mint: v.mint,
        decimals: v.uiTokenAmount.decimals,
        pre: '0',
        post: '0',
      })
      if (
        !owner ||
        owner !== item.owner ||
        v.mint !== item.mint ||
        v.uiTokenAmount.decimals !== item.decimals ||
        (!after.has(v.accountIndex) && !closed.has(name))
      )
        item.invalid = true
      item[side] = v.uiTokenAmount.amount
    }
  }
  return tx
}

export function selectBuyer(t: Tx | null, p: Pool, print: Print): Buy {
  const unclear: Buy = { ...print, outcome: 'unclear' }
  if (!t || t.sig !== print.sig || t.slot !== print.slot || !t.keys.includes(p.address)) return unclear
  const target = Object.entries(t.balances).filter(([, v]) => v.mint === p.mint)
  if (!target.length || target.some(([, v]) => v.invalid)) return unclear
  const candidates: { account: string; owner: string; gain: string }[] = []
  for (const signer of t.signers) {
    const wallets = target.filter(([, v]) => v.owner === signer)
    const net = wallets.reduce((n, [, v]) => n + BigInt(v.post) - BigInt(v.pre), 0n)
    if (net <= 0n) continue
    const increases = wallets.filter(([, v]) => BigInt(v.post) > BigInt(v.pre))
    if (increases.length !== 1) return unclear
    const [account, v] = increases[0]
    if (net !== BigInt(v.post) - BigInt(v.pre)) return unclear
    candidates.push({ account, owner: signer, gain: net.toString() })
  }
  if (candidates.length > 1) return unclear
  if (!candidates.length) return { ...print, outcome: 'pass' }
  const buyer = candidates[0]
  // Only call it routed if a pool-owned account sent the same mint through
  // an intermediary that forwarded tokens to this credited account.
  const routed = t.transfers.some(
    (a, i) =>
      t.balances[a.from]?.owner === p.address &&
      t.balances[a.from].mint === p.mint &&
      a.to !== buyer.account &&
      t.transfers.slice(i + 1).some((b) => b.from === a.to && b.to === buyer.account),
  )
  return { ...print, ...buyer, outcome: routed ? 'route' : 'credit' }
}

export function step(tx: Tx | null, account: string, owner: string, mint: string): Step | null {
  const b = tx?.balances[account]
  if (!tx || !b || b.invalid || b.owner !== owner || b.mint !== mint) return null
  return { time: tx.time, slot: tx.slot, sig: tx.sig, pre: b.pre, post: b.post }
}

export type Call = { kind: 'tx' | 'history'; key: string }

const tokenData = z.object({
  owner: z.enum([
    'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  ]),
  data: z.object({
    parsed: z.object({
      type: z.literal('account'),
      info: z.object({
        owner: z.string(),
        mint: z.string(),
        tokenAmount: z.object({ amount: z.string().regex(/^\d+$/), decimals: z.number().int() }),
      }),
    }),
  }),
})
export function decodeBalances(raw: unknown, buyers: Buyer[], mint: string, minSlot: number) {
  const accounts = z
    .object({
      context: z.object({ slot: z.number().int().min(minSlot) }),
      value: z.array(z.unknown()).length(buyers.length),
    })
    .safeParse(raw)
  if (!accounts.success)
    throw new Problem(503, 'Solana did not return a complete balance check. Please try again.')
  const balances = accounts.data.value.map((value, i) => {
    // A null account is absent at this finalized slot. A different owner or
    // mint, or an unreadable account, is never treated as a zero balance.
    if (value === null) return '0'
    const decoded = tokenData.safeParse(value)
    if (!decoded.success) return null
    const info = decoded.data.data.parsed.info
    const b = buyers[i]
    return info.owner === b.owner && info.mint === mint && info.tokenAmount.decimals === b.decimals
      ? info.tokenAmount.amount
      : null
  })
  return { slot: accounts.data.context.slot, balances }
}

// BlockVectra's keyless path explicitly offers both history methods at
// three requests/second. One shared object paces all of this app's reads.
const publicRpc = [
  'https://api.blockvectra.com/v1/solana_mainnet/public',
  'https://solana-rpc.publicnode.com',
]
export class Rpc {
  constructor(private cfg: Config) {}
  private paused = new Map<string, number>()
  private next = new Map<string, number>()
  private async read(method: string, params: unknown[]) {
    const custom = this.cfg.SOLANA_RPC_URL
    const providers = custom ? [custom] : publicRpc
    let issue: Problem | undefined
    for (const url of providers) {
      if ((this.paused.get(url) ?? 0) > Date.now()) continue
      if (!custom) {
        const start = Math.max(Date.now(), this.next.get(url) ?? 0)
        this.next.set(url, start + (url === publicRpc[0] ? 720 : 2500))
        if (start > Date.now()) await sleep(start - Date.now())
        if ((this.paused.get(url) ?? 0) > Date.now()) continue
      }
      try {
        return await this.request(url, method, params)
      } catch (e) {
        if (!(e instanceof Problem) || e.status === 500) throw e
        issue = e
        if (!this.paused.has(url) || this.paused.get(url)! <= Date.now())
          this.paused.set(url, Date.now() + (e.status === 429 ? 8500 : 5000))
      }
    }
    throw issue ?? new Problem(429, 'Solana history is cooling down. Checks will resume automatically.')
  }
  private async request(url: string, method: string, params: unknown[]) {
    if (!url.startsWith('https://')) throw new Problem(500, 'Solana RPC must use HTTPS.')
    let data: { result?: unknown; error?: { code?: number } }
    try {
      const request = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(12000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Layover/1.0 (Solana market analysis)',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      if (!request.ok) {
        const retry = request.headers.get('retry-after')
        const resume = retry
          ? /^\d+$/.test(retry)
            ? Date.now() + Number(retry) * 1000
            : Date.parse(retry)
          : NaN
        if (resume > Date.now()) this.paused.set(url, resume)
        else if (request.status === 403) this.paused.set(url, Date.now() + 600000)
        await request.body?.cancel()
        const name = this.cfg.SOLANA_RPC_URL
          ? 'Solana RPC'
          : url === publicRpc[0]
            ? 'BlockVectra'
            : 'PublicNode'
        throw new Problem(
          request.status === 429 ? 429 : 503,
          name + ' returned HTTP ' + request.status + '. Please retry shortly.',
        )
      }
      data = await request.json()
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem(503, 'Unable to reach Solana history. Try again shortly.')
    }
    if (data.error || !('result' in data))
      throw new Problem(
        data.error?.code === 429 ? 429 : 503,
        'Solana history is temporarily unavailable (' + (data.error?.code ?? 'empty') + ').',
      )
    return data.result
  }
  async transaction(signature: string): Promise<Tx | null> {
    if (!SIG_RE.test(signature)) throw new Problem(400, 'Invalid transaction signature.')
    const raw = await this.read('getTransaction', [
      signature,
      { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 1 },
    ])
    return compactTx(raw, signature)
  }
  async balances(buyers: Buyer[], mint: string, minSlot: number) {
    if (!buyers.length || buyers.length > 100 || buyers.some((b) => !POOL_RE.test(b.account)))
      throw new Problem(400, 'Invalid group of token accounts.')
    const raw = await this.read('getMultipleAccounts', [
      buyers.map((b) => b.account),
      { encoding: 'jsonParsed', commitment: 'finalized', minContextSlot: minSlot },
    ])
    return decodeBalances(raw, buyers, mint, minSlot)
  }
  async history(account: string, from: number, to: number): Promise<History> {
    if (!POOL_RE.test(account)) throw new Problem(400, 'Invalid token account.')
    const data = z
      .array(row)
      .safeParse(
        await this.read('getSignaturesForAddress', [account, { limit: 1000, commitment: 'finalized' }]),
      )
    if (!data.success) throw new Problem(503, 'Unexpected address history from Solana.')
    const entries = data.data
    // Fetch the most recent page only. A truncated page may still cover our
    // entire interval. Never interpret an incomplete prefix as a zero balance.
    const clipped = entries.length === 1000 && (entries.at(-1)?.slot ?? 0) >= from
    return {
      clipped,
      entries: entries.filter(
        (x) => x.err === null && x.slot >= from && (!x.blockTime || x.blockTime <= to),
      ),
    }
  }
}
export async function searchSignature(market: Market, rpc: Rpc, sig: string) {
  const t = await rpc.transaction(sig)
  if (!t) throw new Problem(404, 'This transaction has no finalized token balances yet.')
  const mints = [
    ...new Set(
      Object.values(t.balances)
        .filter(
          (v) =>
            !v.invalid &&
            v.pre !== v.post &&
            v.mint !== 'So11111111111111111111111111111111111111112' &&
            v.mint !== 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        )
        .map((v) => v.mint),
    ),
  ]
  if (!mints.length) throw new Problem(404, 'No supported token swap in this transaction.')
  const results = await Promise.all(mints.slice(0, 3).map((m) => market.search(m)))
  const found = results.flatMap((r) => r.pools).filter((p) => t.keys.includes(p.address))
  if (!found.length)
    throw new Problem(404, 'No indexed pool matched this transaction. Try the token mint.')
  return { pools: found, source: results[0].source, txTime: t.time, txSig: sig }
}
