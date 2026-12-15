# Running Layover

## Local data

The React production build lives in `dist/`. Wrangler serves it and the Worker on 127.0.0.1 port 8788. Local storage under `.wrangler/` stays separate from the hosted Worker. An optional Vite server proxies API requests to the same local Worker.

The app uses one SQLite-backed Cloudflare Durable Object. [Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) schedule bounded batches of chain reads and future checkpoints. A persisted seed fixes the selected sample. Retries reuse successful reads. An unsubscribe removes future work once the last follower leaves. An analysis already requested can finish without a follower.

Each anonymous session has a random HTTP-only cookie. The database stores its hash as the private identifier. Cookies on HTTPS have the Secure flag. Clearing cookies loses access to that desk. Use Help → Clear my private data before leaving a shared device. The action deletes follows, private labels, inbox and Telegram pairing. Receipts contain public pool and account evidence, and anyone with a link can inspect them.

The cookie lasts 180 days. Dynamic receipts are eligible for cleanup 30 days after their last refresh. A quick check lasts 30 days from creation or saving. The three bundled replays and recorded three-reading watch remain available. Inbox messages expire after 30 days. Pairing links last 10 minutes and are single use. Clearing a cookie alone does not delete server records.

Quick checks use a per-pool cache for 25 seconds. A manual refresh is tied to the selected snapshot. A scheduled reading compares the group with its saved baseline. The scheduler keeps the prior scheduled reading separate so a user pressing **Check again** cannot trigger an alert by repetition. In-progress jobs check the watch generation before recording history or delivering an event. Each browser can run 12 active buyer watches. Completed watches remain available for comparison until expiry. The confirmation and recap are stored before any optional delivery attempt.

When configuring a dedicated Solana provider, enable finalized parsed transactions, address history and [batched account reads](https://solana.com/docs/rpc/http/getmultipleaccounts). The Worker checks the returned slot, owner, mint and decimals. A recheck can succeed during a market feed outage. In that case the latest pool price is left blank.

## Production domains

Both `layover.watch` and `www.layover.watch` are custom domains on the `layover-solana` Worker. Page visits to `www` redirect to the apex with the path and query intact. The original Workers URL stays available for older QR codes. The Worker uses the existing Desk binding on each host. Private follows use a host-specific browser cookie.

The Help links and sharing preview use files hosted on `layover.watch`. Development and tests run from a clean checkout. For production, keep the site's existing files in the ignored paths under `web/public/`. Before deploying from a new checkout, restore them from the running site or your local copies.

```sh
for file in layover-tour.mp4 layover-demo.mp4 layover-tour.vtt layover-demo.vtt art/layover-night-flight.png; do
  curl --fail --show-error --silent "https://layover.watch/$file" --output "web/public/$file" || exit 1
done
```

## Deploy a separate Worker

1. Install dependencies, run `npm run check`, and sign in with `npx wrangler login` if needed.
2. In [wrangler.jsonc](../wrangler.jsonc), choose a unique Worker name and remove the production `routes` or replace them with your own domains. If using your own domain, update the preview image URL in [web/index.html](../web/index.html) and the `www` redirect in [the Worker](../src/server/worker.ts). The first deploy creates its SQLite Durable Object.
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

Choose **Following → Telegram → Create private link**. Start the bot from that link in a private chat. Incoming messages must have the correct webhook secret, a new update ID and a matching private sender and chat. The Worker acknowledges the update before processing the checks. A [forwarded message](https://core.telegram.org/bots/api#message) or a caption can request a lookup. It cannot run a command. Telegram and the bot receive the forwarded content. Only the extracted identifier goes to market search. Private labels stay out of replies.

| Message | Effect |
| --- | --- |
| One mint, pool or forwarded tip | Look up the token and reply with the snapshot and evidence link. No automatic subscription. |
| `/save <check-id>` | Watch that exact buyer group for a day. |
| `/again <check-id>` | Request a fresh observation of the same accounts. |
| `/watch <mint-or-pool>` | Start the original full replay of the latest settled 13 buys in that pool. A mint uses the deepest matching indexed pool. |
| `/list`, `/stop <id>`, `/unlink` | Review saved groups, remove one, or disconnect Telegram. |

The in-app message is written before Telegram delivery. A failed delivery leaves it in Inbox and shows a warning on Following. This integration is optional. The bundled tests simulate Telegram and do not send messages.

## Reproduce a scheduled watch

Set `ORIGIN` for a deployed instance or leave it unset for the local Worker. This command requests real market and chain data, follows the resulting public receipt in an isolated session, waits for two background checks, prints the results and removes the test follow.

```sh
CHECKS=2 node scripts/check-live.mjs 5fpCgbkRsH8n6kn8TpzqKZ9vqMrD7Axkcoz9MTkUwW5U 5 70 watch
```

The numeric arguments select five buys and a minimum age of 70 seconds. Use a different active pool if the sample becomes illiquid. The monitor only reads progress between subscription and removal. Server alarms perform the actual checks. An alert is conditional on the evidence and may never fire.

For deterministic tests, use `npm test` and `npm run test:browser`. Use `CHROMIUM_PATH` to select an existing Chromium binary. The integration tests use Node’s built-in SQLite module and can print an experimental-feature warning on Node 22.
