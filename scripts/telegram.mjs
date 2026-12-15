import { readFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseEnv } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = fileURLToPath(new URL('../', import.meta.url))
function upload(secrets) {
  const cli = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url))
  const result = spawnSync(process.execPath, [cli, 'secret', 'bulk'], {
    cwd: root,
    input: JSON.stringify(secrets),
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 120000,
  })
  if (result.status !== 0)
    throw Error(
      'Wrangler could not update the Worker secrets. Check the selected account and Worker name.',
    )
}

export async function configure(config, mode = '--check', request = fetch, save = upload) {
  if (!['--check', '--enable', '--verify'].includes(mode))
    throw Error('Use --check, --enable or --verify.')
  const token = config.TELEGRAM_BOT_TOKEN ?? ''
  const name = (config.TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '')
  const origin = (config.PUBLIC_ORIGIN ?? '').replace(/\/$/, '')
  if (!/^\d+:[\w-]{24,}$/.test(token)) throw Error('Provide a dedicated TELEGRAM_BOT_TOKEN in .dev.vars.')
  if (name && !/^[\w]{5,32}$/.test(name)) throw Error('Invalid TELEGRAM_BOT_USERNAME.')
  if (!URL.canParse(origin) || !origin.startsWith('https://') || new URL(origin).origin !== origin)
    throw Error('Set PUBLIC_ORIGIN to the deployed https origin without a path.')
  const secret = config.TELEGRAM_WEBHOOK_SECRET || randomBytes(32).toString('hex')
  if (!/^[\w-]{24,256}$/.test(secret))
    throw Error('Invalid TELEGRAM_WEBHOOK_SECRET. Use 24–256 letters, digits, underscores or dashes.')
  if (mode === '--check') return 'Local settings look valid. No network requests made.'
  const target = origin + '/api/telegram/hook'
  async function call(method, body = {}) {
    let json
    try {
      const res = await request('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify(body),
      })
      if (res.ok) json = await res.json()
    } catch {}
    if (!json?.ok)
      throw Error(
        'Telegram could not complete ' + method + '. Check the dedicated token and connectivity.',
      )
    return json.result
  }
  const bot = await call('getMe')
  if (
    !bot?.is_bot ||
    !/^\w{5,32}$/.test(bot.username ?? '') ||
    (name && bot.username.toLowerCase() !== name.toLowerCase())
  )
    throw Error('Telegram bot identity mismatch. No changes made.')
  const info = await call('getWebhookInfo')
  if (info.url && info.url !== target)
    throw Error('This bot already delivers to a different webhook. Use a dedicated Layover bot.')
  if (mode === '--enable') {
    await save({
      PUBLIC_ORIGIN: origin,
      TELEGRAM_BOT_TOKEN: token,
      TELEGRAM_BOT_USERNAME: bot.username,
      TELEGRAM_WEBHOOK_SECRET: secret,
    })
    const set = await call('setWebhook', {
      url: target,
      secret_token: secret,
      allowed_updates: ['message'],
      drop_pending_updates: false,
    })
    if (!set) throw Error('Telegram rejected the webhook.')
  }
  const after = mode === '--enable' ? await call('getWebhookInfo') : info
  if (after.url !== target) throw Error('Telegram is not registered to this deployment.')
  let state
  try {
    const result = await request(origin + '/api/desk', {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (result.ok) state = (await result.json()).telegram
  } catch {}
  if (!state?.enabled || state.bot !== bot.username)
    throw Error(
      'Webhook registered. The deployment is not reporting this bot yet. Run npm run telegram -- --verify after propagation.',
    )
  return 'Verified @' + bot.username + ' and its Layover webhook. No test message was sent.'
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const file = existsSync(root + '.dev.vars') ? root + '.dev.vars' : root + '.env'
    const config = { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env }
    console.log(await configure(config, process.argv[2]))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
