import { identifier } from '../shared/lookup'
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
    text: z.string().max(4096),
  }),
})
export type BotOps = {
  link: (token: string, chat: string) => boolean
  unlink: (chat: string) => void
  list: (chat: string) => Watch[] | undefined
  stop: (chat: string, id: string) => boolean
  watch: (chat: string, address: string) => Promise<string>
}
export type Answer = { chat: string; text: string }
export async function reply(body: unknown, ops: BotOps, origin: string): Promise<Answer | undefined> {
  const result = event.safeParse(body)
  if (!result.success) return
  const { message: m } = result.data
  if (m.from.id !== m.chat.id) return
  const chat = String(m.chat.id),
    input = m.text.trim()
  const [cmd, arg] = input.split(/\s+/, 2)
  const answer = (text: string) => ({ chat, text })
  if (cmd === '/start' && arg && /^[a-f0-9]{40}$/.test(arg)) {
    return answer(
      ops.link(arg, chat)
        ? 'Layover is connected. Send /watch and a Solana mint to follow its latest 13 buys. Use /list or /unlink any time.'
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
  if (cmd === '/list')
    return answer(
      watches.length
        ? watches
            .map(
              (w) =>
                w.symbol +
                ' / ' +
                w.quote +
                ' · ' +
                (w.recorded ? 'saved replay' : w.retained + ' of ' + w.original + ' original accounts') +
                '\n' +
                origin +
                '/r/' +
                w.id +
                '\n/stop ' +
                w.id,
            )
            .join('\n\n')
        : 'Nothing followed yet. Send /watch and a Solana mint.',
    )
  if (cmd === '/stop' && arg && ID_RE.test(arg)) {
    return answer(ops.stop(chat, arg) ? 'Stopped following this move.' : 'No matching watch.')
  }
  const key = identifier(cmd === '/watch' ? input.slice(6) : input)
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
    'Send /watch followed by a mint or pool address. Paste a transaction link to inspect it. Use /list, /stop followed by a receipt ID, or /unlink.',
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
