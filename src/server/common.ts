export type Config = {
  COINGECKO_API_KEY?: string
  PRO_CALLS_PER_DAY?: string
  SOLANA_RPC_URL?: string
  PUBLIC_ORIGIN?: string
  TELEGRAM_BOT_TOKEN?: string
  TELEGRAM_BOT_USERNAME?: string
  TELEGRAM_WEBHOOK_SECRET?: string
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export const now = () => Math.floor(Date.now() / 1000)
export const token = (n = 16) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, '0')).join('')
export async function hash(key: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
}
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(ms, 0)))
export async function mapLimit<T, U>(items: T[], limit: number, f: (v: T, i: number) => Promise<U>) {
  const out: U[] = []
  let i = 0
  async function runner() {
    while (i < items.length) {
      const k = i++
      out[k] = await f(items[k], k)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner))
  return out
}
