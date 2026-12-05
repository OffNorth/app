# AXON — Risk policy

1. **Paper only.** AXON has no order-sending code path and asks for no exchange key. Live execution is DISABLED in UI and code.
2. **No fabricated data.** Missing/failed data is shown as `n/a`, DEGRADED, OFFLINE or STALE; never replaced by defaults, interpolation or simulated activity.
3. **No fake agents.** The AGENTS tab states that no AXON agent exists; the only real automation shown is the bot's paper LLM trader, labelled as such.
4. **Observations vs interpretation.** Scanner lines are measured values with thresholds and source; no predictions.
5. **Alerts** run client-side only while the page is open; no external notification.
6. Any future execution module requires: explicit user opt-in, per-order confirmation, position/loss limits, kill switch, audit log, and a new policy review.
