# AXON — Risk policy

1. **Paper only.** AXON has no order-sending code path and asks for no exchange key. Live execution is DISABLED in UI and code.
2. **No fabricated data.** Missing/failed data is shown as `n/a`, DEGRADED, OFFLINE or STALE; never replaced by defaults, interpolation or simulated activity.
3. **Agents are real or absent.** The only AXON agent is the paper "Clawd": deterministic rules, fictitious $100K, every visit/refusal/entry/exit logged with its reason, no AI, no randomness, no profitability claim. Limits: 0.5 % risk/trade, 3 positions, leverage ≤ 3x, stop 1.5 ATR, daily-loss pause at 2 %, 1 h cooldown per coin, kill switch (flatten + stop). It only runs while the page is open. Fees (0.045 %) and slippage (1 bp) are assumptions; stops fill at the crossed mark price, never better.
4. **Observations vs interpretation.** Scanner lines are measured values with thresholds and source; no predictions.
5. **Alerts** run client-side only while the page is open; no external notification.
6. Any future execution module requires: explicit user opt-in, per-order confirmation, position/loss limits, kill switch, audit log, and a new policy review.

## Multi-strategy paper agent (Clawd)
Clawd runs five deterministic rule-based strategies in parallel (trend + pullback, breakout + volume, Bollinger mean reversion, contrarian funding, post-liquidation-cascade rebound). Each has its own fictitious $100K book, daily-loss pause, cooldown and kill switch. Fewer than 30 trades per strategy is not statistically meaningful; a paper ranking never proves profitability. No real execution.

## Backtest, filtre BTC, consensus (v112)
- **Backtest 30 j** (bouton dans AGENTS) : 3 stratégies testables (tendance, cassure, retour à la moyenne) + consensus, sur ~6 cryptos en bougies 15 min Hyperliquid. Signal sur bougies fermées, entrée à l'ouverture suivante (aucun regard vers l'avenir, vérifié par test), frais/glissement supposés, stop avant objectif dans une même bougie. Financement et liquidations : pas d'historique disponible → non testables.
- **Résultat observé (30 j, un seul régime)** : les 3 stratégies perdent (profit factor 0,40 à 0,76). Aucun paramètre n'a été ajusté sur ces données (ce serait du sur-apprentissage). Conclusion : ne pas leur faire confiance, même en papier.
- **Filtre BTC** : désactivé par défaut ; améliore légèrement le retour à la moyenne, rien sur les deux autres → non confirmé, donc non activé.
- **Consensus** : 0 trade sur 30 j (les signaux ne coïncident pas).
- Exploration : multi-unités de temps et actualités sont du contexte affiché, jamais utilisé pour trader.
- Non réalisé : exécution 24 h/24 côté serveur (nécessite un job serveur ; à décider séparément).

## Recherche de meilleures stratégies (v113)
Méthode : données Hyperliquid réelles, 12 cryptos, bougies 4 h sur ~833 jours (août 2024 → déc. 2026), frais 0,045 % + glissement 1 bp par côté, paramètres de manuel (non ajustés), historique coupé en deux moitiés : on garde ce qui est rentable dans les deux.
- 10 familles testées (Donchian 55/20 et 20/10, croisement EMA 20/50, EMA 50/200, momentum 30 j, RSI(2) long/short, excès RSI 14, référence passive).
- Retenues : **Momentum 30 j** (profit factor 1,10→1,22 selon la moitié, plateau de paramètres : positif sur 15 à 60 j / 5 à 15 %) et **Tendance EMA 50/200** (1,3→1,5). Intervalle de confiance bootstrap à 95 % de l'R moyen : [0,02 ; 0,18] et [0,04 ; 0,17] — positif mais faible (~+0,1 R/trade) ; les trades de cryptos corrélées ne sont pas indépendants, la vraie incertitude est plus large.
- Écartées : Donchian 20/10 (négatif en 2ᵉ moitié), EMA 20/50 (négatif en 2ᵉ moitié), RSI(2) long (négatif), excès RSI 14 (négatif dans les deux moitiés).
- Correction d'un biais pessimiste du backtest : le stop est maintenant rempli à son prix (ou à l'ouverture en cas de gap), pas au plus bas de la bougie. Résultats 15 min recalculés : tendance+repli PF 0,62, cassure 0,97, retour moyenne 0,70 (toujours non rentables).
- Ces deux stratégies 4 h tournent en papier avec stop suiveur 4×ATR, sortie sur signal contraire, sans objectif ; elles gardent leurs positions des jours à semaines (page ouverte requise, ou position conservée en mémoire locale).
