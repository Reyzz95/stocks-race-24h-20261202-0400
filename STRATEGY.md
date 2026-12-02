# NVDAX trend core with bounded reversion scouts

## Main position

The profit engine from round 1 is preserved. After 240 observed closes, buy NVDAX when its 60-bar return is at least 60 bps and its 240-bar return is at least 20 bps. Spend the smaller of available cash and the SDK's 50%-of-equity position room. Sell the whole main position when the 60-bar return is at most -20 bps, then wait 360 batches before another main entry. Main orders retain the original 10,000 bps slippage tolerance; it is permissive and provides no useful protection against a price gap.

The main leg has priority. A held NVDAX core never receives separate scout buys or scout exits. If a main entry signal arrives while a $1 NVDAX scout is held, promote that holding and buy only the remaining weight room. The dev core's entry, exit and order amounts are unchanged from round 1. TSLAX cannot be promoted and never receives core sizing.

## Satellite entries and exits

Each scout spends exactly 1 USDC, the minimum buy size. NVDAX requires a five-observation return of at most -60 bps; TSLAX requires at most -20 bps. Both require 240 observations and a 240-observation return of at least approximately -30 bps, avoiding dip buying into a substantial broader decline. A current batch bar must be present. Positions are never topped up as scouts, and there is a one-batch cooldown after an exit fills.

These are reversion hypotheses: an unusually fast drop inside a relatively stable longer trend may partially retrace. An entry must also pass an estimated round-trip cost check: twice the fee, slippage and latest-depth impact must be below 42 bps. The $1 size makes modeled impact much smaller than on a full-size trade. A cost check alone does not establish predictive edge.

Exit at a marked gain of at least 45 bps over the fee-inclusive buy cost, a marked loss of at least 115 bps, or 60 batches after the buy fills. The gain condition corresponds to roughly a 60 bps raw-price rebound; after sell friction it seeks roughly 30 bps net on a tiny trade. Stops and timeouts are decisions for the next open, so gaps and missing bars can worsen the outcome. NVDAX scouts averaged 32 minutes and TSLAX scouts about 31 minutes on dev.

There is no fill-count target in the decision logic, no scheduled churn, no price or timestamp lookup table, and no order splitting to manufacture fills. A signal can lose; positive expected edge is a hypothesis supported by this small sample, not a guarantee for any individual order.

## Capital and protocol controls

A separate 2 USDC loss budget reserves the entire principal of every open and proposed scout. Accumulated realized scout losses plus these reservations cannot exceed that budget when a new scout is bought. Winning trades do not reset accumulated losses. This limits even a total scout principal write-off to $2, leaving a large cushion relative to the dev core's $13.668581 profit. It does not guarantee the main leg itself will profit in another window.

At most two symbols can be held, and at most two orders can be emitted per reply: the NVDAX core and NVDAX scout are mutually exclusive. Buys respect current cash and weight room; sells in the same reply never finance buys. Minimum notional, pool-depth impact and the hello position cap are checked before scout buys. Scouts allow 50 bps entry slippage and retain a permissive exit tolerance so an adverse move does not trap a position. Fill state changes only on confirmed fills; rejected scout orders leave the position eligible for reevaluation.

Prices, money, quantities and signal comparisons use integer arithmetic. History is bounded to 241 closes per symbol. The only external input is the SDK's hello/batch/fill protocol stream. The strategy reads no files, network, clock or environment, and uses no randomness. Orders execute at the following bar's open. The unchanged vendored SDK validates and serializes replies and assigns core order IDs. Scout IDs depend only on symbol, side and batch sequence.

## Dev evidence and robustness limits

The combined local grade earns **$13.698100**, with **22 own filled orders**, **zero rejections**, **0.6977386% max drawdown**, and identical action logs across the grader's executions and replay check. All ten scout round trips close through their own orders; no forced final sale is needed to reach the floor. The core makes $13.668581; NVDAX scouts add $0.011891 and TSLAX scouts add $0.017628. The grader's doubled-fee action-log sensitivity remains positive at $12.650850.

As a conservative edge diagnostic, use each actual scout's next-open entry and exit prices and deduct a flat 42 bps from its gross return. The three NVDAX scout round trips average **+27.86 bps** and the seven TSLAX scout round trips average **+13.37 bps**. This supports a positive sample average after costs for each signal family. The sample is too small to establish a reliable expected return, and individual scouts lose. Lowering thresholds merely to generate 30 fills produced weaker or negative cost-adjusted diagnostics, so the final version keeps the 22 fills with a positive observed edge.

The grader's hourly equity-change attribution gives **+$13.693887 in the first 12 hours** and **+$0.004213 in the second 12 hours**. These sum to the full run; they are not independently restarted half-window tests. Almost all profit comes from the single NVDAX trend trade in the first half. TSLAX's later scouts include losses, so the positive full-window average must not be read as stable performance in both halves. The rule choices were examined on this same dev data, including nearby thresholds: some nearby settings lose money or miss the fill floor. This is an in-sample result, not independent validation.

The unseen-window rationale is limited but concrete: confirmed momentum can capture a sustained move, exits and a long cooldown limit repeated trend reversals, and the separate tiny scouts seek a different short-horizon behavior without risking the core's capital. No rule depends on the dev date or a known future price. An unseen window may have no profitable trend, lack enough qualifying dips for 20 fills, or move straight through stops; neither profitability nor race guardrail compliance is assured.

## Local runner note

This session's sandbox reports a spurious `EPERM` on successful synchronous child exits and does not deliver Node-to-Node socket stdin correctly. Local grades used a tooling-only preload in `/tmp` that preserves actual child exit statuses and a Python byte relay giving the bot ordinary OS pipes. Neither helper is part of the entry. Before any bot changes, this transport reproduced the round-1 baseline exactly: $13.668581 and result hash `db856db3087a21b557fcef2b8998a0f9a5160ed4e404abff5add7adbbad0a05a`. The kit, SDK, fills and scoring code were not modified. A normal environment should use the plain grading command in the README.
