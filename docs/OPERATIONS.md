# Running Layover

## Local data

The React production build lives in `dist/`. Wrangler serves it and the Worker on 127.0.0.1 port 8788. Local storage under `.wrangler/` stays separate from the hosted Worker. An optional Vite server proxies API requests to the same local Worker.

The app uses one SQLite-backed Cloudflare Durable Object. [Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) schedule bounded batches of chain reads and future checkpoints. A persisted seed fixes the selected sample. Retries reuse successful reads. An unsubscribe removes future work once the last follower leaves. An analysis already requested can finish without a follower.

Each anonymous session has a random HTTP-only cookie. The database stores its hash as the private identifier. Cookies on HTTPS have the Secure flag. Clearing cookies loses access to that desk. Use Help → Clear my private data before leaving a shared device. The action deletes follows, private labels, inbox and Telegram pairing. Receipts contain public pool and account evidence, and anyone with a link can inspect them.

The cookie lasts 180 days. Dynamic receipts are eligible for cleanup 30 days after their last refresh. The three bundled examples remain available. Inbox messages expire after 30 days. Pairing links last 10 minutes and are single use. Clearing a cookie alone does not delete server records.

## Deploy a separate Worker

1. Install dependencies, run `npm run check`, and sign in with `npx wrangler login` if needed.
2. Inspect [wrangler.jsonc](../wrangler.jsonc). Choose a unique Worker name in your own Cloudflare account. The first deploy creates its SQLite Durable Object.
3. Run `npm run deploy`. Use the URL printed by Wrangler as the public origin.
4. For Pro history, run `npx wrangler secret put COINGECKO_API_KEY`. For a dedicated RPC, run `npx wrangler secret put SOLANA_RPC_URL`. Enter secrets at the prompt. Local secret files are never client settings.
5. Open the deployed application and test a replay first. Then try a newly selected trade. A Worker and its object may briefly serve different versions during a [code rollout](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/).

The default keyless providers are [BlockVectra](https://docs.blockvectra.com/en/guides/solana/) and [PublicNode](https://solana.publicnode.com/). Reads are paced, provider cooldowns apply, and a configured HTTPS RPC replaces both defaults. Track provider availability and quotas before a wider launch. A single object is intentional for this demo. It provides a shared cache and quota but limits concurrent throughput.

## Telegram

Browser follows and inbox delivery work without Telegram. To enable a dedicated private bot, obtain a token for a bot you control. Keep it in `.dev.vars`, along with the deployed HTTPS `PUBLIC_ORIGIN`. You may also set the expected username and a separate random webhook secret of 24–256 letters, digits, underscores or dashes.

| Command | Effect |
| --- | --- |
| `npm run telegram` | Validates local settings. Performs no network calls. |
| `npm run telegram -- --enable` | Checks the bot identity and any existing webhook, uploads the four Telegram settings as Worker secrets, then registers and verifies the private webhook. |
| `npm run telegram -- --verify` | Checks the remote bot and deployment without changing registration. |

The setup command refuses to replace a different webhook. It generates a random webhook secret when one is omitted. The script passes secret values to Wrangler on standard input. See the [Telegram Bot API](https://core.telegram.org/bots/api#setwebhook) for delivery details.

Choose **Following → Telegram → Create private link**. Start the bot from that link in a private chat. Incoming messages must have the correct webhook secret, a new update ID and a matching private sender and chat. The bot supports `/watch <mint-or-pool>`, `/list`, `/stop <receipt-id>` and `/unlink`. For a mint, it picks the highest-liquidity matching indexed pool and its most recent settled group of 13 buys. Use the web picker to choose a specific trade.

The in-app message is written before Telegram delivery. A failed delivery leaves it in Inbox and shows a warning on Following. This integration is optional. The bundled tests simulate Telegram and do not send messages.

## Reproduce a scheduled watch

Set `ORIGIN` for a deployed instance or leave it unset for the local Worker. This command requests real market and chain data, follows the resulting public receipt in an isolated session, waits for two background checks, prints the results and removes the test follow.

```sh
CHECKS=2 node scripts/check-live.mjs 5fpCgbkRsH8n6kn8TpzqKZ9vqMrD7Axkcoz9MTkUwW5U 5 70 watch
```

The numeric arguments select five buys and a minimum age of 70 seconds. Use a different active pool if the sample becomes illiquid. The monitor only reads progress between subscription and removal. Server alarms perform the actual checks. An alert is conditional on the evidence and may never fire.

For deterministic tests, use `npm test` and `npm run test:browser`. Use `CHROMIUM_PATH` to select an existing Chromium binary. The integration tests use Node’s built-in SQLite module and can print an experimental-feature warning on Node 22.
