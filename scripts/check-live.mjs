const base = process.env.ORIGIN || 'http://127.0.0.1:8788'
const key = process.argv[2] || '5fpCgbkRsH8n6kn8TpzqKZ9vqMrD7Axkcoz9MTkUwW5U'
const size = Number(process.argv[3] || 5),
  age = Number(process.argv[4] || 975)
const mode = process.argv[5]
let cookie = ''
async function api(path, method = 'GET', payload) {
  const r = await fetch(base + '/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Layover': 'web', cookie },
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
  const text = await r.text()
  if (!r.ok) throw new Error(r.status + ' ' + text.slice(0, 160))
  return JSON.parse(text)
}
const t = await api('tape/' + key)
let p = t.trades.findLast((t0) => t.serverTime - t0.time >= age)
if (!p)
  throw new Error(
    'No matching historical trade. This sample covers ' +
      (t.serverTime - t.trades[0]?.time) +
      ' seconds.',
  )
console.log('Pool', t.pool.symbol, t.source, 'count', t.trades.length, 'age', t.serverTime - p.time)
const { id } = await api('moves', 'POST', { pool: key, size, time: p.time, sig: p.sig })
console.log(base + '/r/' + id)
for (let i = 0; i < 90; i++) {
  const { job, move } = await api('moves/' + id)
  if (job) {
    console.log('progress', i, job.phase, job.checks, job.pending, job.reason ?? '')
    if (job.failed) throw new Error('Job failed')
    await new Promise((r) => setTimeout(r, 2500))
    continue
  }
  const stats = (m) =>
    console.log(
      'outcomes',
      m.original.map((x) => x.outcome).join(' '),
      'accounts',
      m.accounts.length,
      'later buys',
      m.later.length,
      'missing',
      m.accounts.filter((a) => a.missing.length).length,
      'times',
      m.points.map((p) => p.elapsed),
    )
  stats(move)
  if (mode === 'watch') {
    const d = await api('follow/' + id, 'PUT', { mode: 'change', min: 0 })
    console.log('following', d.watches[0])
    const before = move.points.length
    const next = d.watches.find((w) => w.id === id)?.next
    let success = false
    try {
      if (next) {
        const target = Number(process.env.CHECKS || 1)
        while (Date.now() / 1000 < move.at + (before + target - 1) * 300 + 300) {
          await new Promise((r) => setTimeout(r, 5000))
          const res = await api('moves/' + id)
          if (res.move.points.length >= before + target) {
            console.log('updated without a refresh request')
            stats(res.move)
            console.log(
              'coverage',
              res.move.points.map((p) => [p.elapsed, p.gap]),
              'capped',
              res.move.saturated,
            )
            success = true
            console.log('alerts', (await api('desk')).messages.length)
            break
          }
        }
      }
    } finally {
      console.log('removed', (await api('follow/' + id, 'DELETE')).watches.length)
    }
    if (!success) throw new Error('Scheduled observation did not finish.')
  }
  process.exit(0)
}
throw new Error('Failed to finish before test limit')
