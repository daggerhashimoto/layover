import { SIG_RE, POOL_RE } from './types'

export function addresses(text: string) {
  const parts = text.split(/[^1-9A-HJ-NP-Za-km-z]+/)
  return [...new Set(parts.filter((p) => SIG_RE.test(p) || POOL_RE.test(p)))]
}

// Extract only a chain identifier from forwarded messages. Users' pasted text,
// Telegram links, handles and tracking parameters never go to the market API.
export function identifier(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return ''
  const matches = addresses(trimmed)
  if (matches.length > 1) return null
  if (matches.length) return matches[0]
  const symbol = trimmed.replace(/^\$/, '')
  return /^[\p{L}\p{N}_.-]{1,28}$/u.test(symbol) ? symbol : null
}
