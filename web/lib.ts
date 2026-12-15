import { useEffect, useRef, useState } from 'react'
import type { Move } from '../src/shared/types'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      headers: { 'Content-Type': 'application/json', 'X-Layover': 'web' },
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new HttpError(0, 'Could not connect. Check your network and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data)
    throw new HttpError(
      res.status,
      (data as { error?: string } | null)?.error ?? 'Layover is temporarily unavailable. Please retry.',
    )
  return data as T
}
export const errorText = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Please retry.'
export function useFeed<T>(path: string | null, delay?: number | ((data: T) => number)) {
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({ path: '' })
  const [nonce, setNonce] = useState(0)
  const ref = useRef(delay)
  ref.current = delay
  useEffect(() => {
    if (!path) return
    const ctrl = new AbortController()
    let timer: number | undefined
    const load = async () => {
      try {
        const data = await api<T>(path, 'GET', undefined, ctrl.signal)
        if (ctrl.signal.aborted) return
        set({ path, data })
        const wait = typeof ref.current === 'function' ? ref.current(data) : ref.current
        if (wait) timer = window.setTimeout(load, wait)
      } catch (err) {
        if (ctrl.signal.aborted) return
        set((v) => ({ path, data: v.path === path ? v.data : undefined, error: errorText(err) }))
        if (ref.current) timer = window.setTimeout(load, 18000)
      }
    }
    void load()
    return () => {
      ctrl.abort()
      window.clearTimeout(timer)
    }
  }, [path, nonce])
  return {
    ...(path === state.path ? state : { data: undefined, error: undefined }),
    refresh: () => setNonce((n) => n + 1),
  }
}
export function navigate(
  path: string,
  { replace, keepScroll }: { replace?: boolean; keepScroll?: boolean } = {},
) {
  const changed = location.pathname !== new URL(path, location.origin).pathname
  if (replace) history.replaceState({}, '', path)
  else history.pushState({}, '', path)
  window.dispatchEvent(new Event('layover'))
  if (changed && !keepScroll) window.scrollTo({ top: 0, behavior: 'instant' })
}
export function useLocation() {
  const [url, set] = useState(() => new URL(location.href))
  useEffect(() => {
    const update = () => set(new URL(location.href))
    window.addEventListener('popstate', update)
    window.addEventListener('layover', update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('layover', update)
    }
  }, [])
  return url
}
const fmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export const num = (n: number, d = 2) => n.toLocaleString('en-US', { maximumFractionDigits: d })
export const compact = (n: number) =>
  Math.abs(n) >= 1000 ? fmt.format(n) : num(n, Math.abs(n) < 0.01 ? 8 : 2)
export const money = (n: number) =>
  '$' +
  (n >= 10000
    ? fmt.format(n)
    : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const price = (n: number) =>
  n > 0 ? '$' + (n >= 1 ? num(n, 4) : n.toLocaleString('en-US', { maximumSignificantDigits: 5 })) : '—'
export const clock = (s: number, sec = true) => new Date(s * 1000).toISOString().slice(11, sec ? 19 : 16)
export const date = (s: number) =>
  new Date(s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const timeAgo = (s: number) => {
  const span = Date.now() / 1000 - s
  return span < 60
    ? 'just now'
    : span < 3600
      ? Math.floor(span / 60) + 'm ago'
      : span < 86400
        ? Math.floor(span / 3600) + 'h ago'
        : date(s)
}
export const localLink = (url: string) =>
  ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)
export const poolLink = (p: string) => 'https://www.geckoterminal.com/solana/pools/' + p
export const sol = (s: string, type: 'tx' | 'account' | 'token' = 'tx') =>
  'https://solscan.io/' + type + '/' + s
export const tstamp = (m: Move) => date(m.at) + ' · ' + clock(m.at) + ' UTC'
export const label = (t: number) =>
  t < 60 ? t + 's' : t < 3600 ? Math.floor(t / 60) + 'm ' + (t % 60) + 's' : (t / 3600).toFixed(1) + 'h'
export const blanks = (n: number) => Array.from({ length: n }, (_, i) => i)
export function jump(id: string, elapsed?: number, min?: number) {
  const q = new URLSearchParams()
  if (elapsed !== undefined) q.set('t', String(elapsed))
  if (min !== undefined) q.set('min', String(min))
  return '/r/' + id + (q.size ? '?' + q : '')
}
