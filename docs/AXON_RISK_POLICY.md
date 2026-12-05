# AXON — Risk policy

1. **Paper only.** AXON has no order-sending code path and asks for no exchange key. Live execution is DISABLED in UI and code.
2. **No fabricated data.** Missing/failed data is shown as `n/a`, DEGRADED, OFFLINE or STALE; never replaced by defaults, interpolation or simulated activity.
3. **Agents are real or absent.** The only AXON agent is the paper "Clawd": deterministic rules, fictitious $100K, every visit/refusal/entry/exit logged with its reason, no AI, no randomness, no profitability claim. Limits: 0.5 % risk/trade, 3 positions, leverage ≤ 3x, stop 1.5 ATR, daily-loss pause at 2 %, 1 h cooldown per coin, kill switch (flatten + stop). It only runs while the page is open. Fees (0.045 %) and slippage (1 bp) are assumptions; stops fill at the crossed mark price, never better.
4. **Observations vs interpretation.** Scanner lines are measured values with thresholds and source; no predictions.
5. **Alerts** run client-side only while the page is open; no external notification.
6. Any future execution module requires: explicit user opt-in, per-order confirmation, position/loss limits, kill switch, audit log, and a new policy review.

## Multi-strategy paper agent (Clawd)
Clawd runs five deterministic rule-based strategies in parallel (trend + pullback, breakout + volume, Bollinger mean reversion, contrarian funding, post-liquidation-cascade rebound). Each has its own fictitious $100K book, daily-loss pause, cooldown and kill switch. Fewer than 30 trades per strategy is not statistically meaningful; a paper ranking never proves profitability. No real execution.
