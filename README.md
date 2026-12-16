# Polar Night Defensive Dip + Gated Trend

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/giber76/polar-night-sol-sprint/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/giber76/polar-night-sol-sprint/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

Bounty: https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242

Entry for make.fun "Polar Night SOL Hourly Sprint" (bars-replay/v1, hourly
Solana bars, 3-day final window, long only, 25% weight cap, must beat
buy-and-hold, >= 8 trades, max drawdown <= 25%).

Strategy (see main.ts for full rationale):
- 15% seed across SOL/JITOSOL/WETH/RAY on the first tradable bar
  (guarantees the 8-trade minimum, keeps some upside).
- Dip entries at 24% of equity (max 4 positions) only when MACD(6/13/5)
  is above its signal line and CCI(7) <= -100.
- Exits: +2% take-profit, -4% stop, 2.5% trailing stop in profit,
  CCI >= 150, RSI >= 75 in profit; 4-bar cooldown.
- Gated trend-add every 12 bars only in a confirmed broad uptrend
  (>=70% of universe with positive 12-bar momentum, median >= +2%).

Parameters were selected for robustness across rolling 72-bar
sub-windows of the dev dataset plus a return-mirrored bull-regime check,
not for the single best dev score.

Run: `node main.ts` (Node >= 22.18), speaks agent-fun/bars-replay/v1 on
stdin/stdout via the vendored SDK shim.
