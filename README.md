# Layover

**What happened to the buyers behind that Solana alert?**

[Open Layover](https://layover-solana.cagindonmez.workers.dev/) · [Watch the 1m 52s demo](https://layover-solana.cagindonmez.workers.dev/layover-demo.mp4) · [Inspect the 15-minute receipt](https://layover-solana.cagindonmez.workers.dev/r/santa?t=900&min=0) · [Read the method](docs/METHOD.md)

Someone posts a token in your group chat. Fifteen minutes later the price is up and the number of qualifying accounts looks unchanged. Are the same accounts still there?

On December 15, 2026, thirteen consecutive buys hit a PumpSwap pool in 41 seconds. At fifteen minutes, thirteen tracked accounts were still above their baselines. **Only four were the same accounts.** The other nine had arrived later. The pool price was up 10.2%. Net tokens added by the original group were up 4.4%, or **down 68.1%** with its largest buyer excluded.

![The 15-minute santa receipt splits four original accounts from nine later arrivals](docs/receipt.png)

## Try it in a minute

1. Open the [santa replay](https://layover-solana.cagindonmez.workers.dev/r/santa?t=0&min=0). Press Play. Pause at +15m.
2. Toggle **Exclude largest buyer**. Toggle **$5 minimum** to test whether very small buys drive the conclusion.
3. Select **+30m**, then **Inspect largest buyer**. The tracked account is empty. Follow its transactions to inspect when the balance changed.
4. Use **Share** to copy a link to an exact checkpoint or export a 1920 × 1080 PNG. The QR code opens the underlying evidence.
5. Try the [TRUMP replay](https://layover-solana.cagindonmez.workers.dev/r/trump?t=0&min=0). Thirteen buys there yielded one qualifying account.
6. Open [PENGUIN at two hours](https://layover-solana.cagindonmez.workers.dev/r/penguin?t=7200&min=0). All nine originals qualified again. Four had been below the threshold an hour earlier. Choose **Returned** to inspect their checks, then scrub to +24h.

These are reproducible recordings of public transactions. They open without a key. Each recording includes the transactions used for the comparison. Saved recordings never send alerts.

## Follow a new move

Press **/** to search. Paste a mint, pool, Solscan transaction link or message containing an address. The browser extracts the identifier locally. Choose a settled trade on the chart and select the last 5, 10, 13 or 20 buy transactions up to its slot.

![A real CoinGecko trade window on Solana with the selected buy sample](docs/market.png)

Use **Follow while checking** if the shared RPC is busy. Once verified, select an alert rule and optionally add a private label such as *Morning scan*. Close the tab. **Following** keeps the receipt, and **Inbox** records changes that persist across two observations. A follow runs until 24 hours after the selected trade. Save up to 12 moves per browser.

A label also answers a useful question about the calls you save. At 15 minutes, how often did at least half the original accounts still qualify? The comparison separates buy sample sizes, fixes the minimum at zero, and excludes incomplete observations and groups below five originals. Expand a label to audit the individual receipts.

![Comparing two real calls from the same private label at 15 minutes](docs/following.png)

In the [TWO observation](https://layover-solana.cagindonmez.workers.dev/r/f8270833c78f5f204c274296?t=600&min=0), 26 later accounts qualified at five minutes. At ten minutes, 25 of those same accounts still qualified. The browser was closed during those checks. The server generated this single alert. The [archived balances](tests/fixtures/two.json) and [alert test](tests/analysis.test.ts) reproduce the event offline after the live receipt expires.

![A real inbox alert from two consecutive Solana balance checks](docs/inbox.png)

## Run locally

Use Node 22.12 or later and npm. This is an independent web app and Worker built for the Long Tail [Analytics, Data & Media track](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data). It runs from this directory without the Android project, a wallet, a database server or any paid credentials.

```sh
npm ci
npm run dev
```

Visit [http://127.0.0.1:8788](http://127.0.0.1:8788). The command builds the web client and starts a local Cloudflare Worker with SQLite-backed Durable Object storage. Keep it running for scheduled checks. For live frontend development, start `npm run web` in another terminal. Otherwise, rebuild the web client with `npm run build` after frontend edits.

For optional server settings, copy [`.env.example`](.env.example) to `.dev.vars` and restart the Worker. Both local secret filenames are ignored. Keep keys off the client and out of Git.

| Setting | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Pro onchain API access, including historical trade ranges. Leave blank for the recent GeckoTerminal feed. |
| `PRO_CALLS_PER_DAY` | Optional guard on this app’s daily upstream Pro requests. Defaults to 1,000 per UTC day. |
| `SOLANA_RPC_URL` | Optional dedicated HTTPS Solana mainnet RPC. Use a provider that supports parsed transactions and address history. |
| `PUBLIC_ORIGIN`, `TELEGRAM_BOT_TOKEN` | Only needed for the optional private bot. See [delivery setup](docs/OPERATIONS.md). |
| `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Optional bot identity check and webhook secret for the setup command. It can derive the username and generate a secret. |

The public RPC endpoints are shared. Analysis may take seconds or several minutes on busy pools. A receipt link works while verification runs. The server caches completed reads and retries throttled work. If a job pauses, retry from its receipt. Use a dedicated RPC for sustained use.

## How CoinGecko API is used

[Powered by CoinGecko API](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com).

[Trending pools](https://docs.coingecko.com/reference/trending-pools-network) and [pool search](https://docs.coingecko.com/reference/search-pools) identify the actual Solana market. [Pool trades](https://docs.coingecko.com/reference/pool-trades-contract-address) determine the selected slot, sample, timing, size in USD, candle chart, earliest later buys and price at each checkpoint. The selected trade’s USD price stays fixed for the $5 qualification test.

The public feed covers up to 300 recent trades. With Pro access, [trades within a time range](https://docs.coingecko.com/reference/pool-trades-contract-address-range) reconstruct the selected window and each later interval independently. Busy historical intervals are split to recover the earliest arrivals. The same logic runs on scheduled follow-ups when the recent page has rolled over.

## How Solana is used

The Worker reads finalized [transactions](https://solana.com/docs/rpc/http/gettransaction). It checks the selected pool and mint, identifies signer-owned net credits after the whole transaction, and distinguishes a routed credit from a swap that left no signer with more of the base token.

It uses [address history](https://solana.com/docs/rpc/http/getsignaturesforaddress) to reconstruct balances of those token accounts across venues. A receipt links each path to its signer, token account, selected buy and observed balance changes. No wallet connection, signing or trading permission is involved.

A signer can control multiple addresses. Transfers and swaps can both change a balance. These are sampled account observations. They cannot establish intent, personal identity, realized profit or an investment outcome. See the [calculation, alert rules and limits](docs/METHOD.md).

## Verify the build

```sh
npm run check
npx playwright install chromium
npm run test:browser
```

The default browser suite uses local recordings and storage. Run `LIVE=1 npm run test:browser` for a real pool search, verification, follow, label and unfollow. For a deployed instance, set `ORIGIN` to its HTTPS origin. See [operations](docs/OPERATIONS.md) for a scheduled test, deployment and Telegram setup.

## Project layout

| Location | Role |
| --- | --- |
| [web](web) | React client, interactive account diagram, trade picker, private desk and QR export |
| [src/server](src/server) | Worker, SQLite storage, alarms, provider adapters and private Telegram webhook |
| [src/shared](src/shared) | Shared types, identifier extraction, account comparisons and alert rules |
| [recordings](recordings) | Public, fixed replay evidence |
| [tests](tests) | Unit, database, provider, setup and browser checks |
