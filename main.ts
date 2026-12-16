// Polar Night SOL Hourly Sprint entry.
//
// Design (72 hourly bars, long only, 25% weight cap, must beat buy-and-hold,
// at least 8 trades, drawdown <= 25%):
//
// 1. Seed: on the first tradable bar buy a small equal slice (15% of equity
//    in total) of the four lowest-volatility majors (SOL, JITOSOL, WETH,
//    RAY). Four buys plus their eventual exits/flattening guarantee the
//    8-trade minimum even if no signal ever fires, and the seed keeps some
//    upside participation without taking full buy-and-hold drawdown.
// 2. Dip entries: a symbol is bought at 24% of equity (max 4 positions)
//    only when its short MACD (6/13/5) is above its signal line AND its
//    CCI(7) is at or below -100: an oversold dip inside an uptrend, not a
//    falling knife. Candidates are ranked by 12-bar momentum.
// 3. Exits, checked every bar: +2% take-profit, -4% stop, 2.5% trailing
//    stop from the peak close while in profit, CCI(7) >= 150, or RSI >= 75
//    while in profit. A 4-bar cooldown follows every exit.
// 4. Gated trend-add: every 12 bars, only if at least 70% of the universe
//    has positive 12-bar momentum and the median 12-bar momentum is at
//    least +2% (a confirmed broad uptrend), top the four strongest symbols
//    up toward a breadth-scaled gross exposure. This is the bull-window
//    participation sleeve; in chop/bear windows it stays off and the bot
//    mostly holds cash, which is how it beats buy-and-hold there.
//
// Parameters were chosen on the dev window's rolling 72-bar sub-windows
// (and a return-mirrored copy as a bull-regime check), favouring settings
// that were robust across windows over the single best dev score.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const FAST = 6;
const SLOW = 13;
const SIGNAL = 5;
const CCI_BARS = 7;
const CCI_ENTRY = -100;
const CCI_EXIT = 150;
const RSI_EXIT = 75;
const ROI = 0.02;
const STOP = 0.04;
const TRAIL = 0.025;
const COOLDOWN = 4;
const STAKE = 0.24;
const MAX_POS = 4;
const SEED_TOTAL = 0.15;
const SEED = ['SOL', 'JITOSOL', 'WETH', 'RAY'];
const MAX_SLIPPAGE_BPS = 300;

const closes = new Map<string, number[]>();
const typical = new Map<string, number[]>();
const peak = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
let seeded = false;

function emaSeries(h: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out = [h[0]];
  for (let i = 1; i < h.length; i++) out.push(h[i] * k + out[i - 1] * (1 - k));
  return out;
}

interface Sig { macdHist: number; cci: number; rsi: number; mom12: number }

function signal(symbol: string): Sig | null {
  const h = closes.get(symbol);
  if (!h || h.length < SLOW + SIGNAL) return null;
  const fast = emaSeries(h, FAST);
  const slow = emaSeries(h, SLOW);
  const macd = fast.map((v, i) => v - slow[i]);
  const sig = emaSeries(macd, SIGNAL);
  const tp = typical.get(symbol)!.slice(-CCI_BARS);
  const mean = tp.reduce((a, x) => a + x, 0) / tp.length;
  const mad = tp.reduce((a, x) => a + Math.abs(x - mean), 0) / tp.length;
  const cci = mad === 0 ? 0 : (tp[tp.length - 1] - mean) / (0.015 * mad);
  let gain = 0;
  let loss = 0;
  for (let j = Math.max(1, h.length - 14); j < h.length; j++) {
    const ch = h[j] - h[j - 1];
    if (ch > 0) gain += ch; else loss -= ch;
  }
  const rsi = gain + loss === 0 ? 50 : (100 * gain) / (gain + loss);
  const mom12 = h.length > 12 ? h[h.length - 1] / h[h.length - 13] - 1 : 0;
  return { macdHist: macd[macd.length - 1] - sig[sig.length - 1], cci, rsi, mom12 };
}

await runBars({
  onBatch(state, batch) {
    const symbols = state.hello.symbols.map((s) => s.symbol);
    for (const bar of batch.bars) {
      const c = Number(bar.c);
      if (!closes.has(bar.symbol)) { closes.set(bar.symbol, []); typical.set(bar.symbol, []); }
      closes.get(bar.symbol)!.push(c);
      typical.get(bar.symbol)!.push((Number(bar.h) + Number(bar.l) + c) / 3);
    }
    if (state.warmingUp) return [];
    const t = batch.seq - state.warmupBars;
    const equity = Number(state.equity);
    let cashLeft = Number(state.cash);
    const orders: OrderInput[] = [];
    const bought = new Set<string>();

    const buy = (symbol: string, notional: number) => {
      const room = Number(state.weightRoom(symbol));
      const amt = Math.min(notional, room, cashLeft);
      if (amt < Number(state.hello.fees.min_notional_quote_units) || bought.has(symbol)) return;
      orders.push({ side: 'buy', symbol, notional_quote_units: BigInt(Math.floor(amt)), max_slippage_bps: MAX_SLIPPAGE_BPS });
      cashLeft -= amt;
      bought.add(symbol);
    };

    // Seed sleeve.
    if (!seeded) {
      seeded = true;
      for (const s of SEED) if (symbols.includes(s) && state.close(s) !== null) buy(s, (equity * SEED_TOTAL) / SEED.length);
      return orders;
    }

    const sigs = new Map<string, Sig>();
    for (const s of symbols) { const g = signal(s); if (g) sigs.set(s, g); }

    // Exits.
    let selling = false;
    for (const [symbol, pos] of state.positions) {
      const c = Number(state.close(symbol) ?? 0n);
      if (!peak.has(symbol)) peak.set(symbol, c);
      peak.set(symbol, Math.max(peak.get(symbol)!, c));
      const value = Number(state.value(symbol, pos.qty));
      const cost = Number(pos.cost);
      const g = sigs.get(symbol);
      const exit =
        value >= cost * (1 + ROI) ||
        value <= cost * (1 - STOP) ||
        (c < peak.get(symbol)! * (1 - TRAIL) && value > cost) ||
        (g !== undefined && g.cci >= CCI_EXIT) ||
        (g !== undefined && g.rsi >= RSI_EXIT && value > cost);
      if (exit) {
        orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        cooldownUntil.set(symbol, t + COOLDOWN);
        peak.delete(symbol);
        selling = true;
      }
    }

    // Dip entries.
    const candidates = symbols
      .filter((s) => !state.positions.has(s) && (cooldownUntil.get(s) ?? -1) <= t)
      // Falling-knife guard: skip a dip whose 12-bar momentum is already
      // deeply negative, however oversold CCI says it is.
      .filter((s) => { const g = sigs.get(s); return g !== undefined && g.macdHist > 0 && g.cci <= CCI_ENTRY && g.mom12 > -0.06; })
      .sort((a, b) => sigs.get(b)!.mom12 - sigs.get(a)!.mom12);
    const room = MAX_POS - state.positions.size;
    for (const s of candidates.slice(0, Math.max(0, room))) buy(s, equity * STAKE);

    // Gated trend-add.
    if (!selling && t >= 12 && t % 12 === 0 && sigs.size === symbols.length) {
      const moms = symbols.map((s) => sigs.get(s)!.mom12).sort((a, b) => a - b);
      const breadth = moms.filter((m) => m > 0).length / symbols.length;
      const median = moms[Math.floor(moms.length / 2)];
      if (breadth >= 0.7 && median >= 0.02) {
        const gross = 0.1 + 0.8 * breadth;
        const per = Math.min(STAKE, gross / 4);
        const ranked = [...symbols].sort((a, b) => sigs.get(b)!.mom12 - sigs.get(a)!.mom12);
        for (const s of ranked.slice(0, 4)) {
          if (sigs.get(s)!.mom12 <= 0) continue;
          const cur = state.positions.has(s) ? Number(state.value(s, state.positions.get(s)!.qty)) : 0;
          const want = equity * per - cur;
          if (want > equity * 0.03) buy(s, want);
        }
      }
    }
    return orders;
  },
});
