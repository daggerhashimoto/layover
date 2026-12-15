import { addresses, identifier } from '../shared/lookup'
import { CHECK_ID, checkBrief, checkPath, type Check, type Tracked } from '../shared/check'
import { ID_RE } from '../shared/types'
import type { Watch } from '../shared/types'
import type { Config } from './common'
import { Problem } from './common'
import { z } from 'zod'

export function enabled(c: Config): boolean {
  return !!(
    c.TELEGRAM_BOT_TOKEN &&
    /^[\w]{5,32}$/.test(c.TELEGRAM_BOT_USERNAME ?? '') &&
    /^[\w-]{24,256}$/.test(c.TELEGRAM_WEBHOOK_SECRET ?? '') &&
    c.PUBLIC_ORIGIN?.startsWith('https://')
  )
}
const event = z.object({
  update_id: z.number().int(),
  message: z.object({
    chat: z.object({ type: z.literal('private'), id: z.number().int().positive() }),
    from: z.object({ id: z.number().int().positive(), is_bot: z.literal(false) }),
    text: z.string().max(4096).optional(),
    caption: z.string().max(4096).optional(),
    forward_origin: z.unknown().optional(),
    forward_date: z.unknown().optional(),
  }),
})
export type BotOps = {
  link: (token: string, chat: string) => boolean
  unlink: (chat: string) => void
  list: (chat: string) => Watch[] | undefined
  stop: (chat: string, id: string) => boolean
  watch: (chat: string, address: string) => Promise<string>
  tracking: (chat: string) => Tracked[]
  check: (chat: string, key: string, action: 'token' | 'again' | 'save') => Promise<Check>
}
export type Answer = { chat: string; text: string }
export async function reply(body: unknown, ops: BotOps, origin: string): Promise<Answer | undefined> {
  const result = event.safeParse(body)
  if (!result.success) return
  const { message: m } = result.data
  if (m.from.id !== m.chat.id) return
  const chat = String(m.chat.id),
    input = (m.text ?? m.caption ?? '').trim()
  if (!input) return
  // A forwarded message can contain a command written by somebody else.
  // Its only supported action is a read-only token lookup.
  const forwarded = m.forward_origin !== undefined || m.forward_date !== undefined || !m.text
  const [cmd, arg] = forwarded ? ['', ''] : input.split(/\s+/, 2)
  const answer = (text: string) => ({ chat, text })
  if (cmd === '/start' && arg && /^[a-f0-9]{40}$/.test(arg)) {
    return answer(
      ops.link(arg, chat)
        ? 'Layover is connected. Send one Solana token address or forward a tip to check its buyers. Use /list or /unlink any time.'
        : 'This link expired or was already used. Generate a new link in Layover.',
    )
  }
  if (cmd === '/unlink') {
    ops.unlink(chat)
    return answer('Telegram delivery disconnected. Your watches remain in Layover.')
  }
  const watches = ops.list(chat)
  if (!watches)
    return answer('Open Layover, then connect Telegram from Following. ' + origin + '/following')
  if (cmd === '/list') {
    const rows = [
      ...ops
        .tracking(chat)
        .map((x) =>
          [
            x.symbol +
              ' · ' +
              x.kept +
              ' of ' +
              x.total +
              ' at half or more' +
              (x.unknown ? ' · ' + x.unknown + ' unknown' : ''),
            origin + checkPath(x.latest),
            '/stop ' + x.group,
          ].join('\n'),
        ),
      ...watches.map((w) =>
        [
          w.symbol +
            ' / ' +
            w.quote +
            ' · ' +
            (w.recorded ? 'saved replay' : w.retained + ' of ' + w.original + ' original accounts'),
          origin + '/r/' + w.id,
          '/stop ' + w.id,
        ].join('\n'),
      ),
    ]
    if (!rows.length) return answer('Nothing followed yet. Forward a tip or paste a token address.')
    let output = ''
    for (const row of rows) {
      if (output.length + row.length > 3750)
        return answer(output + '\n\nView the rest in Following. ' + origin + '/following')
      output += (output ? '\n\n' : '') + row
    }
    return answer(output)
  }
  if (cmd === '/stop' && arg && ID_RE.test(arg)) {
    return answer(ops.stop(chat, arg) ? 'Stopped following this move.' : 'No matching watch.')
  }
  const query = cmd === '/watch' ? input.slice(6) : input
  if (addresses(query).length > 1)
    return answer('I found multiple addresses. Send just the token you want to check.')
  const key = identifier(query)
  const action = cmd === '/save' ? 'save' : cmd === '/again' ? 'again' : 'token'
  if (action !== 'token' || (cmd !== '/watch' && key && key.length >= 32 && key.length <= 44)) {
    if (action !== 'token' && (!arg || !CHECK_ID.test(arg)))
      return answer('Use ' + cmd + ' with the check ID in your result.')
    try {
      const check = await ops.check(chat, action === 'token' ? key! : arg, action)
      const tracked = ops.tracking(chat).find((x) => x.group === check.group)
      return answer(
        [
          action === 'save'
            ? tracked?.due
              ? 'Watching these buyers for 24 hours.'
              : 'This watch has finished.'
            : '',
          checkBrief(check),
          origin + checkPath(check.id),
          check.buyers.length && !tracked ? 'Watch for 24 hours with /save ' + check.id : '',
          check.buyers.length ? 'Recheck with /again ' + check.id : '',
        ]
          .filter(Boolean)
          .join('\n'),
      )
    } catch (e) {
      return answer(e instanceof Problem ? e.message : 'Couldn’t check these buyers. Please try again.')
    }
  }
  if (key && key.length >= 32) {
    if (cmd !== '/watch' || key.length > 44)
      return answer('Choose the pool and moment here. ' + origin + '/?q=' + encodeURIComponent(key))
    try {
      const id = await ops.watch(chat, key)
      return answer(
        'Following the last 13 buy transactions from this pool. Check verification progress at ' +
          origin +
          '/r/' +
          id,
      )
    } catch (e) {
      return answer(
        e instanceof Problem ? e.message : 'The move could not be followed. Try from the web app.',
      )
    }
  }
  return answer(
    'Paste one token address for a buyer check. Use /save with a check ID to watch it, /again to recheck, /list to see your watches or /stop with an ID to remove one. Use /watch with a mint for a 13-buy replay or /unlink to disconnect.',
  )
}
export async function deliver(config: Config, ans: Answer): Promise<boolean> {
  if (!enabled(config)) return false
  try {
    const response = await fetch(
      'https://api.telegram.org/bot' + config.TELEGRAM_BOT_TOKEN + '/sendMessage',
      {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: ans.chat,
          text: ans.text.slice(0, 4000),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(7000),
      },
    )
    return response.ok && ((await response.json()) as { ok: boolean }).ok
  } catch {
    return false
  }
}
