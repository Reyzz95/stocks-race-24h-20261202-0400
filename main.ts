import { runBars, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const ACTIVE_SYMBOLS = ['NVDAX'] as const;
const FAST_LOOKBACK = 60;
const SLOW_LOOKBACK = 240;
const ENTRY_FAST_BPS = 60n;
const ENTRY_SLOW_BPS = 20n;
const EXIT_FAST_BPS = -20n;
const MAX_SLIPPAGE_BPS = 10_000;
const COOLDOWN_BARS = 360;

const closes = new Map<string, bigint[]>();
const cooldownUntil = new Map<string, number>();

// Small mean-reversion scouts. The large NVDAX trend leg always has priority.
const SCOUTS = [
  { symbol: 'NVDAX', dipBps: 60n, maxBars: 60 },
  { symbol: 'TSLAX', dipBps: 20n, maxBars: 60 },
] as const;
const SCOUT_NOTIONAL = 1_000_000n;
const scouts = new Map<string, number>();
const scoutCooldown = new Map<string, number>();
const scoutCosts = new Map<string, bigint>();
let scoutLoss = 0n;
const SCOUT_LOSS_BUDGET = 2_000_000n;

function returnBps(history: readonly bigint[], lookback: number): bigint | null {
  if (history.length <= lookback) return null;
  const now = history[history.length - 1];
  const then = history[history.length - 1 - lookback];
  if (now === undefined || then === undefined || then === 0n) return null;
  return ((now - then) * 10_000n) / then;
}

function updateHistory(batch: Batch): void {
  for (const bar of batch.bars) {
    const history = closes.get(bar.symbol) ?? [];
    history.push(BigInt(bar.c));
    if (history.length > SLOW_LOOKBACK + 1) history.shift();
    closes.set(bar.symbol, history);
  }
}

await runBars({
  onBatch(state, batch) {
    updateHistory(batch);
    if (state.warmingUp) return [];

    for (const fill of batch.fills) {
      if (fill.status !== 'filled' || !fill.client_id.startsWith('scout-')) continue;
      if (fill.side === 'buy') {
        scouts.set(fill.symbol, batch.seq);
        scoutCosts.set(fill.symbol, BigInt(fill.notional_quote_units));
      } else {
        const cost = scoutCosts.get(fill.symbol) ?? 0n;
        // Sell notional in this protocol is already net of the sell fee.
        const proceeds = BigInt(fill.notional_quote_units);
        if (proceeds < cost) scoutLoss += cost - proceeds;
        scoutCosts.delete(fill.symbol);
        scouts.delete(fill.symbol);
        scoutCooldown.set(fill.symbol, batch.seq + 1);
      }
    }

    const orders: OrderInput[] = [];
    let remainingCash = state.cash;
    for (const symbol of ACTIVE_SYMBOLS) {
      const history = closes.get(symbol);
      if (history === undefined) continue;
      const fast = returnBps(history, FAST_LOOKBACK);
      const slow = returnBps(history, SLOW_LOOKBACK);
      if (fast === null || slow === null) continue;

      const held = state.positions.get(symbol);
      const entry = batch.seq >= (cooldownUntil.get(symbol) ?? 0) &&
        fast >= ENTRY_FAST_BPS && slow >= ENTRY_SLOW_BPS;
      if (held !== undefined && scouts.has(symbol)) {
        if (entry) {
          // Promote an existing scout rather than delaying a main-leg signal.
          scouts.delete(symbol);
          scoutCosts.delete(symbol);
          const room = state.weightRoom(symbol);
          const amount = room < remainingCash ? room : remainingCash;
          if (amount >= BigInt(state.hello.fees.min_notional_quote_units)) {
            orders.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS });
            remainingCash -= amount;
          }
        }
      } else if (held !== undefined) {
        if (fast <= EXIT_FAST_BPS) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
          cooldownUntil.set(symbol, batch.seq + COOLDOWN_BARS);
        }
      } else if (
        batch.seq >= (cooldownUntil.get(symbol) ?? 0) &&
        fast >= ENTRY_FAST_BPS &&
        slow >= ENTRY_SLOW_BPS &&
        state.close(symbol) !== null
      ) {
        const room = state.weightRoom(symbol);
        const amount = room < remainingCash ? room : remainingCash;
        if (amount >= BigInt(state.hello.fees.min_notional_quote_units)) {
          orders.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS });
          remainingCash -= amount;
        }
      }
    }
    // Reserve the entire principal of open and proposed scouts. Even a total
    // write-off cannot exhaust more than this budget; gains never refill it.
    let scoutReserved = [...scoutCosts.values()].reduce((sum, cost) => sum + cost, 0n);
    for (const config of SCOUTS) {
      const { symbol } = config;
      // Never trade stale bars or send both sides of a symbol in one reply.
      if (!batch.bars.some(bar => bar.symbol === symbol) || orders.some(order => order.symbol === symbol)) continue;
      const held = state.positions.get(symbol);
      const since = scouts.get(symbol);
      if (held !== undefined) {
        if (since === undefined) continue;
        const value = state.value(symbol, held.qty);
        const gainBps = ((value - held.cost) * 10_000n) / held.cost;
        if (gainBps >= 45n || gainBps <= -115n || batch.seq - since >= config.maxBars) {
          orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS,
            client_id: `scout-sell-${symbol}-${batch.seq}` });
        }
      } else {
        const history = closes.get(symbol);
        const move = history === undefined ? null : returnBps(history, 5);
        const trend = history === undefined ? null : returnBps(history, SLOW_LOOKBACK);
        if (move === null || trend === null || trend < -30n || move > -config.dipBps ||
            batch.seq < (scoutCooldown.get(symbol) ?? 0) ||
            scoutLoss + scoutReserved + SCOUT_NOTIONAL > SCOUT_LOSS_BUDGET) continue;
        const min = BigInt(state.hello.fees.min_notional_quote_units);
        const impact = state.impactBps(symbol, SCOUT_NOTIONAL);
        // Require room for costs within the 60-bps rebound target.
        if (SCOUT_NOTIONAL < min || remainingCash < SCOUT_NOTIONAL || state.weightRoom(symbol) < SCOUT_NOTIONAL ||
            impact === null || impact * 2n + BigInt(2 * (state.hello.fees.fee_bps + state.hello.fees.slippage_bps)) >= 42n ||
            state.positions.size >= state.hello.caps.max_open_positions) continue;
        orders.push({ side: 'buy', symbol, notional_quote_units: SCOUT_NOTIONAL, max_slippage_bps: 50,
          client_id: `scout-buy-${symbol}-${batch.seq}` });
        remainingCash -= SCOUT_NOTIONAL;
        scoutReserved += SCOUT_NOTIONAL;
      }
    }
    return orders;
  },
});
