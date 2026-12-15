# Layover

**Who’s still holding?**

Paste a Solana token address or a tip containing one. Layover checks a small group of recent buyers, shows how many still have at least half their purchase above their starting balance, and follows the same accounts for a day if you choose. No wallet needed.

[Open Layover](https://layover-solana.cagindonmez.workers.dev/) · [Watch the 2m 39s walkthrough](https://layover-solana.cagindonmez.workers.dev/layover-demo.mp4) · [Captions](web/public/layover-demo.vtt) · [View an exported receipt](docs/buyer-receipt.png)

![Layover’s buyer check with a jet taking off over a runway drawn in ASCII](docs/home.png)

## Try the buyer check

[Watch a 43-second buyer check](https://layover-solana.cagindonmez.workers.dev/layover-tour.mp4) · [Captions](web/public/layover-tour.vtt) · [Run locally](#run-locally)

1. [Open Home](https://layover-solana.cagindonmez.workers.dev/). Paste an address or select a trending token. If you only know the symbol, confirm the mint before continuing.
2. Select a line to see the wallet, purchase transactions and exact token amounts. **Check again** reads those same accounts.
3. Choose **Watch for 24h**. Add a private label such as *Morning chat* to compare tips in **Following**. An early change must appear at two scheduled checks. A recap arrives in **Inbox** after a day even if the count never changed.
4. **Share** copies a timestamped result or exports a PNG with a QR code. Labels and watches stay private. Localhost links and QR codes point back to the local app.

### A count that hid two changes

Open the [first reading](https://layover-solana.cagindonmez.workers.dev/check/9935df3d76b2cc7cdc75d1ca), then select **+5 min**. Six of ten buyers held at least half in both readings. The $0.20 buyer dropped below half and the $134.52 buyer rose above it. The original token amount covered by their balances rose from **16% to 66%**. Exclude the largest buyer and the rest stayed near **38%**. At **+15 min** the same two changes triggered one inbox alert.

![Two accounts cross the halfway mark while the group count stays flat](docs/quick-check.png)

The [first two readings](recordings/shift.json) and [confirmation](recordings/confirmation.json) come from Solana mainnet on December 15, 2026. A balance can change through transfers or new deposits. [See the math and limits](docs/METHOD.md).

## Full trade replays

[Open the 15-minute replay](https://layover-solana.cagindonmez.workers.dev/r/santa?t=900&min=0) · [Jump to the replay in the walkthrough](https://layover-solana.cagindonmez.workers.dev/layover-demo.mp4#t=115)

Use **Pick a trade** to investigate a particular alert. This view follows later arrivals as well as the original buyers. It counts any increase over a starting balance by default and has an optional $5 minimum. The quick buyer check uses the half-purchase rule.

On December 15, 2026, thirteen consecutive buys hit a PumpSwap pool in 41 seconds. At fifteen minutes, thirteen tracked accounts were still above their baselines. **Only four were the same accounts.** The other nine had arrived later. The pool price was up 10.2%. Net tokens added by the original group were up 4.4%, or **down 68.1%** with its largest buyer excluded.

![The 15-minute santa receipt splits four original accounts from nine later arrivals](docs/receipt.png)

### Inspect the original group

1. Open the [santa replay](https://layover-solana.cagindonmez.workers.dev/r/santa?t=0&min=0). Press Play. Pause at +15m.
2. Toggle **Exclude largest buyer**. Toggle **$5 minimum** to test whether very small buys drive the conclusion.
3. Select **+30m**, then **Inspect largest buyer**. The tracked account is empty. Follow its transactions to inspect when the balance changed.
4. Use **Share** to copy a link to an exact checkpoint or export a 1920 × 1080 PNG. The QR code opens the underlying evidence.
5. Try the [TRUMP replay](https://layover-solana.cagindonmez.workers.dev/r/trump?t=0&min=0). Thirteen buys there yielded one qualifying account.
6. Open [PENGUIN at two hours](https://layover-solana.cagindonmez.workers.dev/r/penguin?t=7200&min=0). All nine originals qualified again. Four had been below the threshold an hour earlier. Choose **Returned** to inspect their checks, then scrub to +24h.

These are reproducible recordings of public transactions. They open without a key. Each recording includes the transactions used for the comparison. Saved recordings never send alerts.

### Follow a specific trade

Press **/** to search. Paste a mint, pool, Solscan transaction link or message containing an address. The browser extracts the identifier locally. Choose a settled trade on the chart and select the last 5, 10, 13 or 20 buy transactions up to its slot.

![A GeckoTerminal trade window on Solana with the selected buy sample](docs/market.png)

Use **Follow while checking** if the shared RPC is busy. Once verified, select an alert rule and optionally add a private label such as *Morning scan*. Close the tab. **Following** keeps the receipt, and **Inbox** records changes that persist across two observations. A follow runs until 24 hours after the selected trade. Save up to 12 moves per browser.

A label also answers a useful question about the calls you save. At 15 minutes, how often did at least half the original accounts still qualify? The comparison separates buy sample sizes, fixes the minimum at zero, and excludes incomplete observations and groups below five originals. Expand a label to audit the individual receipts.

![Earlier interface comparing two real calls from the same private label at 15 minutes](docs/following.png)

In the [TWO observation](https://layover-solana.cagindonmez.workers.dev/r/f8270833c78f5f204c274296?t=600&min=0), 26 later accounts qualified at five minutes. At ten minutes, 25 of those same accounts still qualified. The browser was closed during those checks. The server generated this single alert. The [archived balances](tests/fixtures/two.json) and [alert test](tests/analysis.test.ts) reproduce the event offline after the live receipt expires.

![Earlier interface showing a real inbox alert from two consecutive Solana balance checks](docs/inbox.png)

## Design

The [Night Flight release](https://github.com/kimbotai1337/layover/releases/tag/night-flight) includes the private X brand kit, offline post editor, launch clips and original founder demo with audio and captions.

The [runway](web/Runway.tsx) renders an original night scene as characters using [Bayer ASCII Art](https://github.com/kimbotai1337/kimbot-skills/tree/main/skills/bayer-ascii-art). Runway lights and reflections pause offscreen and respect reduced motion. The aircraft lights up during a lookup.

The [43 pictograms](docs/pictograms.png) use a shared [24-unit drawing grid](web/Icons.tsx). Each mint gets a deterministic [pixel mark](web/tone.ts) so two tokens with the same symbol can look different. Always confirm the full address when choosing a token.

## Run locally

Use Node 22.12 or later and npm. This is an independent web app and Worker built for the Long Tail [Analytics, Data & Media track](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data). It runs from this directory without the Android project, a wallet, a database server or any paid credentials.

```sh
npm ci
npm run dev
```

Visit [http://127.0.0.1:8788](http://127.0.0.1:8788). The command builds the web client and starts a local Cloudflare Worker with SQLite-backed Durable Object storage. Keep it running for scheduled checks. For live frontend development, start `npm run web` in another terminal. Otherwise, rebuild the web client with `npm run build` after frontend edits.

Opening `web/index.html` from disk takes you to the local app when it’s running. If the server is stopped, run `npm start` in the Layover folder and select **Open Layover**.

For optional server settings, copy [`.env.example`](.env.example) to `.dev.vars` and restart the Worker. Both local secret filenames are ignored. Keep keys off the client and out of Git.

| Setting | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Pro onchain API access, including historical trade ranges. Leave blank for the recent GeckoTerminal feed. |
| `PRO_CALLS_PER_DAY` | Optional guard on this app’s daily upstream Pro requests. Defaults to 1,000 per UTC day. |
| `SOLANA_RPC_URL` | Optional dedicated HTTPS Solana mainnet RPC. Use a provider that supports parsed transactions and address history. |
| `PUBLIC_ORIGIN`, `TELEGRAM_BOT_TOKEN` | Only needed for the optional private bot. See [delivery setup](docs/OPERATIONS.md). |
| `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Optional bot identity check and webhook secret for the setup command. It can derive the username and generate a secret. |

The public RPC endpoints are shared. A quick check reads up to ten buy transactions and one batch of account balances. A recheck needs only the account batch and an optional price update. A full replay can take several minutes on busy pools. A replay link works while verification runs. The server caches completed reads and retries throttled work. If a replay pauses, retry from its receipt. Use a dedicated RPC for sustained use.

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
