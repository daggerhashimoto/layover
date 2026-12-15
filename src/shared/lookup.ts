import { SIG_RE, POOL_RE } from './types'

// Extract only a chain identifier from forwarded messages. Users' pasted text,
// Telegram links, handles and tracking parameters never go to the market API.
export function identifier(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/[^1-9A-HJ-NP-Za-km-z]+/)
  const address = parts.find((p) => SIG_RE.test(p) || POOL_RE.test(p))
  if (address) return address
  const symbol = trimmed.replace(/^\$/, '')
  return /^[\p{L}\p{N}_.-]{1,28}$/u.test(symbol) ? symbol : null
}
