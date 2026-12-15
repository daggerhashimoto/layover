# Reading a Layover receipt

Layover asks how the **composition** of a group changed after an alert. It follows specific signer-owned token accounts in one Solana base mint. Token amounts use integer atomic units for balance differences. Prices, display conversions and percentages use floating point.

## Quick buyer checks

We select the exact pool address or the highest-liquidity indexed pool matching the pasted base mint. A symbol needs an explicit selection. The browser extracts a single address from pasted text. We ask for clarification if there is more than one.

The first check uses up to ten distinct buy transactions in that pool, aiming to end about 15 minutes ago. The newest minute and trades older than 24 hours are excluded. With Pro access we try a historical range if a busy pool has already rolled past the target. With a shorter window we use the oldest available complete group, or five buys if fewer than ten are available. We display actual sample times and reject a window with fewer than five settled buys. The sample can omit intervening sales.

For each sampled transaction, we check the signature, pool, slot and base mint. We require a single signer with a net increase in one identifiable receiving account. Additional buys by that signer count once, with their gains summed. We leave out signers with conflicting accounts or an ambiguous first slot, and distinguish unresolved transactions from those with no net signer gain. A signer is a wallet, which may be automated. Several wallets can belong to one person.

The starting balance is the token amount immediately before that account’s first sampled buy. A buyer counts when twice the difference between its checked and starting balances is at least the sum of its sampled gains. The comparison uses integers. Someone who started at 20 and added 100 needs a balance of at least 70.

We read all selected accounts in one finalized [Solana account batch](https://solana.com/docs/rpc/http/getmultipleaccounts). An absent account at that slot has a zero balance. A different owner, mint, token program or decimal precision produces an unknown. Unknowns remain visible in the denominator, suppress group size calculations and cannot confirm a crossover. The price is the latest available pool trade after the final sampled buy through the observed slot. A missing price leaves the balance result usable.

**Buy size left** sums the increase for each buyer, bounded between zero and that buyer’s original sampled gain, then divides by all sampled gains of those buyers. This prevents a later deposit to one account from covering decreases in other accounts. **Exclude largest buyer** repeats that calculation after removing the signer with the largest sampled token increase. The count and diagram keep the full group. The dollar amounts beside buyers come from the sampled trades’ USD volume. This is a snapshot of balances. It cannot distinguish continuous ownership from leaving and returning.

| December 15, 2026 UTC | Finalized slot | Buyers at half or more | Buy size left | Without the largest |
| --- | ---: | ---: | ---: | ---: |
| 16:55:05 | 481881098 | 6/10 | 15.7% | 38.0% |
| 17:00:05 | 481882492 | 6/10 | 66.3% | 37.8% |
| 17:10:05 | 481885245 | 6/10 | 66.3% | 37.8% |

The [two observations](../recordings/shift.json) include the purchase signatures and before/after amounts. The [third reading](../recordings/confirmation.json) reuses the exact same group. [Tests](../tests/checks.test.ts) reconstruct both crossovers. The larger account changed from one atomic unit to 17,492,927.810951 tokens. Its starting balance was 6,724,481.131198 and it had added 12,496,802.137655, so its new balance covered 86.17% of that increase.

## What a watch does

The saved group runs after 5, 15 and 30 minutes and after 1, 2, 4, 8 and 24 hours. One early alert may fire if the same account is across the halfway mark from its saved state at two successive scheduled readings. Manual checks do not count toward that rule. The final recap compares against the saved reading even if the group is unchanged. Provider outages can delay readings. A failed last reading retries for up to an hour and the app marks an unfinished watch.

Private source labels group the user’s saved results in Following. We show each call at save, +15 minutes and +24 hours. We leave out unresolved purchases, groups below five buyers, missing balances and scheduled checks more than five minutes late. These comparisons describe individual small samples with varying buy windows. They cannot rank an entire chat or predict an outcome.

## Work through a full replay

The [santa replay](https://layover-solana.cagindonmez.workers.dev/r/santa?t=900&min=0) starts at the end of [slot 481820896](https://solscan.io/block/481820896), December 15, 2026 at 13:17:38 UTC. The selected [transaction](https://solscan.io/tx/DExhLU5C4YzxZrVzBBXfYRRryFFuxoDnCM9p7tzk6wWzjDJ4VpbRy3CnhBxs9bBeHE7zYwBnVeTtcb7yQ568Ght) is a routed buy in [this PumpSwap pool](https://www.geckoterminal.com/solana/pools/5fpCgbkRsH8n6kn8TpzqKZ9vqMrD7Axkcoz9MTkUwW5U). The [full receipt](../recordings/santa.json) includes its signatures, checkpoint prices and account steps.

| Checkpoint | Qualifying originals | Qualifying later accounts | Pool price vs alert | Original group’s net additions vs alert | Excluding largest buyer |
| --- | ---: | ---: | ---: | ---: | ---: |
| Alert | 13 | 0 | 0.0% | 0.0% | 0.0% |
| +5m | 11 | 4 | −3.4% | −30.4% | −52.1% |
| +10m | 6 | 9 | +11.1% | −18.8% | −61.4% |
| +15m | 4 | 9 | +10.2% | +4.4% | −68.1% |
| +20m | 4 | 9 | +8.5% | +4.4% | −68.1% |
| +30m | 2 | 8 | −0.1% | −112.7% | −87.3% |
| +1h | 2 | 7 | +7.8% | −113.4% | −88.4% |

The largest buyer’s account went from about 1.45 million tokens before its first sampled buy to 7.63 million at +15m, then to zero by +30m. A fall beyond 100% is possible because the group can also move tokens it owned before the first observed purchases. A falling token balance alone cannot distinguish a sale from a transfer.

Data powered by [CoinGecko API](https://www.coingecko.com/en/api). Account balances come from finalized Solana transactions. Figures above use all positive increases. The $5 test is available as a [separate view](https://layover-solana.cagindonmez.workers.dev/r/santa?t=900&min=5).

## Selecting a moment

1. Select a pool and trade. The anchor is the **end of its Solana slot**. The UI requires 60 seconds of settling time. Transaction reads also require finalized commitment.
2. Merge split prints in the same transaction and direction. Filter anomalous and wrong-mint prints. Order the surviving prints by slot, preserving the feed’s chronological ordering within it.
3. Take the last requested number of buys through that slot. The words “straight buys” appear only when all the last sampled prints were buys.
4. Freeze the original sample. Collect up to the first **32 subsequent buy transactions** in that pool. A 33rd marks the sample as capped. Follow those credited accounts for the rest of the window, including activity outside the selected pool.
5. Compare at 5, 10, 15, 20, 30 and 60 minutes, then 2, 4, 8 and 24 hours. The last observed trade at or before a checkpoint supplies its price. Method links to that print and shows its time. An illiquid pool may have an old last price.

[Capture](../src/server/capture.ts) saves early arrivals before a busy rolling feed can discard them. [Range reconstruction](../src/server/window.ts) reads later windows separately from the alert. A missing window can make the result partial. With a key, the app can look back 30 days, subject to pool history, the RPC’s retention and the request budget. A historical window too dense to reconstruct within the budget is rejected.

## Counting accounts

- A buy qualifies for tracing when one unambiguous signer has a positive net balance change in the base mint across the transaction, attributable to one credited token account. The selected pool must appear in the transaction. Distinct signers are not necessarily distinct people.
- A transaction with no net signer gain contributes no buyer. Multiple credible recipients, a signer switching credited accounts or missing transaction evidence are unresolved. Repeated buys into the same credited account do not create extra buyers.
- An original account starts at its balance immediately before the first sampled credited buy. A later account starts at its balance at the alert. Activity before its first later buy matters. The account can appear only after the sampled buy.
- We check the most recent 1,000 signatures per token account and read the transactions needed for the boundaries. A clipped history, missing time, unresolvable same-slot ordering, ownership change or missing boundary produces an unknown where applicable. Long trails can show a subset of observations. Their account sheet is labeled.
- To qualify, the balance minus the baseline must be positive. With the minimum on, that difference multiplied by the alert price must also be at least $5. Only original accounts that qualified at the alert enter the original-group comparison. An account can leave and later requalify.
- A blue dashed path marks an original that qualifies now after a known earlier checkpoint below the cutoff. The time strip shows qualifying checks in green, misses crossed out and unknowns with a question mark. A solid path does not establish that a balance stayed above the threshold between checkpoints.

### The largest-buyer test

Rank the qualifying originals by total credited token amount in the sampled buys. For each original, calculate its balance at the checkpoint minus its own baseline, including negative values. Sum these differences for the whole original group at alert and again at the checkpoint.

```text
change = 100 × (checkpoint sum / alert sum − 1)
```

Exclude the largest credited buyer from **both** sums and repeat. Prices and all historical activity stay fixed. The comparison describes concentration in the observed group. It cannot predict what the market would have done without the trade.

## Inbox rules

Two consecutive **post-alert** checkpoints must be complete and satisfy the same test.

| Rule | Trigger |
| --- | --- |
| Original buyers fade | At least five originals qualified. Fewer than half still qualify at both checks. |
| A second wave arrives | The same later accounts qualify at both checks. Their count is at least three and at least half the size of the original group. |
| One buyer changes the direction | At least three originals qualified. The full group’s net additions are flat or rising while the group without its largest buyer is down at least 30% at both checks. |

**Any change** includes all three. At most one alert is selected at each checkpoint, prioritizing a decline in originals and then concentration. Each kind can fire once per browser and receipt while retained. Saving a replay or following after a completed change does not backfill the inbox. A rule preview on a receipt illustrates what the selected checks would detect.

The private source comparison uses complete 15-minute readings with at least five qualifying originals and no dollar minimum. It groups the user’s own labels by buy sample size. Counts reflect the selected receipts only. Overlapping moments and repeated calls can share accounts.

The [comparison functions](../src/shared/analysis.ts), [transaction parser](../src/server/solana.ts), [boundary planner](../src/server/pipeline.ts) and [tests](../tests/analysis.test.ts) are available for inspection.
