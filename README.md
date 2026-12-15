# Layover

Layover tracks Solana token balances for a group of buyers. A buyer check measures how many accounts still hold at least half their original purchase above their starting balance. A trade replay compares the original group with later arrivals at each checkpoint.

[Open the app](https://layover.watch/) · [Sample buyer check](https://layover.watch/check/9935df3d76b2cc7cdc75d1ca) · [Sample replay](https://layover.watch/r/santa?t=900&min=0)

## Run locally

Use Node.js 22.12 or later and npm. The included replays work without credentials.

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

The default browser suite uses local recordings and storage. Run `LIVE=1 npm run test:browser` to check the hosted Help links and exercise a real pool search, verification, follow, label and unfollow. For a deployed instance, set `ORIGIN` to its HTTPS origin. See [operations](docs/OPERATIONS.md) for a scheduled test, deployment and Telegram setup.

## Project layout

| Location | Role |
| --- | --- |
| [web](web) | React client, interactive account diagram, trade picker, private desk and QR export |
| [src/server](src/server) | Worker, SQLite storage, alarms, provider adapters and private Telegram webhook |
| [src/shared](src/shared) | Shared types, identifier extraction, account comparisons and alert rules |
| [recordings](recordings) | Public, fixed replay evidence |
| [tests](tests) | Unit, database, provider, setup and browser checks |
