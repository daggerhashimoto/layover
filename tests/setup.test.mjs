import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configure } from '../scripts/telegram.mjs'

const token = '1234:' + 'x'.repeat(36)
const cfg = { TELEGRAM_BOT_TOKEN: token, PUBLIC_ORIGIN: 'https://layover.example' }
test('setup validates locally by default and keeps secrets out of errors', async () => {
  const noNetwork = () => {
    throw Error('unexpected network call')
  }
  assert.match(await configure(cfg, undefined, noNetwork), /No network/)
  await assert.rejects(configure({ ...cfg, PUBLIC_ORIGIN: 'http://localhost' }), /https/)
  await assert.rejects(
    configure(
      cfg,
      '--enable',
      () => {
        throw Error(token)
      },
      noNetwork,
    ),
    (error) => !error.message.includes(token),
  )
})
test('a dedicated webhook is installed and checked without sending any messages', async () => {
  let uploaded,
    registered = ''
  const calls = []
  const fake = async (url, opts) => {
    if (url === cfg.PUBLIC_ORIGIN + '/api/desk')
      return Response.json({ telegram: { enabled: true, bot: 'layoverbot' } })
    const method = url.split('/').at(-1)
    calls.push(method)
    const json = JSON.parse(opts.body)
    if (method === 'setWebhook') {
      assert.equal(json.secret_token, uploaded.TELEGRAM_WEBHOOK_SECRET)
      assert.equal(json.drop_pending_updates, false)
      registered = json.url
    }
    return Response.json({
      ok: true,
      result:
        method === 'getMe'
          ? { is_bot: true, username: 'layoverbot' }
          : method === 'getWebhookInfo'
            ? { url: registered }
            : true,
    })
  }
  const result = await configure(cfg, '--enable', fake, (s) => {
    uploaded = s
  })
  assert.equal(registered, cfg.PUBLIC_ORIGIN + '/api/telegram/hook')
  assert.equal(uploaded.TELEGRAM_WEBHOOK_SECRET.length, 64)
  assert.deepEqual(calls, ['getMe', 'getWebhookInfo', 'setWebhook', 'getWebhookInfo'])
  assert.match(result, /Verified/)
  assert.equal(result.includes(token), false)
  registered = 'https://other.example/webhook'
  await assert.rejects(
    configure(cfg, '--enable', fake, () => assert.fail('must not change credentials')),
    /different webhook/,
  )
})
