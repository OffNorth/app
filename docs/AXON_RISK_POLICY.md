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

## Recherche large de stratégies (v114)
Données : Hyperliquid réelles, 12 cryptos, bougies 1 h (208 j), 4 h (833 j) et 1 j (agrégées), frais+glissement 11 bp aller-retour, paramètres de manuel, historique coupé en 3 tiers chronologiques. **141 combinaisons (stratégie × unité de temps) testées** → avec autant de tests, quelques réussites sont dues au hasard ; on exige : profit factor > 1,1 dans les 3 tiers, ≥ 100 trades, borne basse de l'IC95 de l'R moyen > 0 (24 retenues, toutes de la même famille : suivi de tendance).
- **Tout ce qui est contre-tendance échoue** : RSI(2/3/14), Bollinger, z-score, marteaux, climax de volume : profit factor 0,4 à 0,95, négatifs dans presque tous les tiers.
- **Momentum / suivi de tendance fonctionne** : Donchian 40 j/20 j (4 h : 1,44/1,49/1,52), Supertrend(10,3) 1 j, croisement EMA 20/50 1 j, MACD passage de zéro 1 j, momentum 60 j 4 h… Un seul facteur sous différentes formes (corrélés) : ce ne sont pas 24 sources d'avantage indépendantes.
- **Cross-sectionnel (long top-3 / short bottom-3)** : momentum négatif, réversion instable → rejeté. **Paire ETH/BTC** : instable → rejeté. **Saisonnalité horaire/jour** : le nombre de créneaux « stables » correspond à ce que le hasard donne → rejeté.
- **Funding réel (fundingHistory Hyperliquid, ~800 j)** : contrarien sur extrêmes PF 0,96 ; seuils absolus 1,02 ; avec la tendance 0,98 → pas d'avantage (la stratégie « Contrarien financement » en direct n'a donc pas de base solide).
- Ajoutées en papier : Donchian 40 j (4 h), Supertrend (1 j), EMA 20/50 (1 j). Les 5 stratégies 15 min d'origine restent pour comparaison ; le backtest montre qu'elles n'ont pas d'avantage.
- Limites : une seule période de marché (2024-2026, avec phases haussières et baissières), cryptos corrélées, avantage modeste (≈ +0,1 à +0,5 R par trade selon la stratégie), aucune garantie. Le jeu de 6 cryptos du backtest en page (BTC, ETH, SOL + plus gros volumes du moment) peut donner des chiffres différents de la recherche sur 12 (ex. Donchian 1ʳᵉ moitié négative sur ces 6).

## Agent papier serveur 24 h/24 (v115)
- Fonction Edge Supabase `axon-agent` (projet « marches »), planifiée par pg_cron toutes les 5 min (`axon-paper-tick`). État dans la table `axon_paper` (RLS activée, aucune policy : accès service uniquement ; lecture publique via GET de la fonction).
- Exécute les 5 stratégies de tendance (momentum 30 j, EMA 50/200, Donchian 40 j en 4 h ; Supertrend et EMA 20/50 en 1 j) avec un compte fictif de 100 000 $ chacune. Décisions d'entrée/sortie uniquement à la clôture des bougies 4 h / 1 j (≥ 1 min après) ; stops suiveurs contrôlés à chaque passage (5 min) au prix de marque Hyperliquid (rempli au prix franchi, jamais mieux).
- Même code que la page (copie dans `supabase/functions/axon-agent/`, simplifiée aux 5 stratégies). Aucune clé d'échange, aucun ordre réel, aucune exécution réelle possible depuis cette fonction.
- Arrêt : `update axon_paper set state = jsonb_set(state, '{enabled}', 'false') where id = 'main';` ou `select cron.unschedule('axon-paper-tick');`.
- Limites : fonction publique en lecture (données fictives) ; un POST public déclencherait un passage (garde-fou : minimum 2 min entre passages) ; l'état ne garde que 300 trades clos par stratégie.

## v119 — Diversification, autres cryptos, régimes, serveur (résultats de recherche)

Données réelles Hyperliquid, frais 11 pb aller-retour, paramètres de la stratégie non réglés sur ces tests. **Rien de tout cela n'est appliqué au code live** : ce sont des mesures, pas des recommandations d'allocation.

**Hors univers (18 cryptos jamais utilisées pour choisir les stratégies, bougies 4 h)** — profit factor : momentum 30 j 1,44 · EMA 50/200 1,33 · Donchian 1,22 · Supertrend 1,41 · EMA 20/50 (1 j) 1,18. Toutes > 1 : le résultat ne vient pas du choix des 12 cryptos d'origine.

**Régimes (BTC au-dessus / en dessous de sa moyenne 100 j)** — toutes les stratégies ont un PF > 1 dans les deux régimes (haussier / baissier) : momentum 1,52 / 1,15 · EMA 50/200 1,24 / 1,42 · Donchian 1,46 / 1,14 · Supertrend 1,31 / 1,39 · EMA 20/50 2,31 / 1,55.

**Corrélation des P&L journaliers** — momentum–EMA 50/200 0,74 · momentum–Donchian 0,63 · EMA 50/200–Donchian 0,59 (même facteur : trois façons de suivre la tendance 4 h). Supertrend ≈ −0,09 / −0,06 avec les stratégies 4 h ; EMA 20/50 0,17 à 0,30.

**Portefeuille (30 cryptos, 0,5 % de risque par trade, 791 jours)** — stratégies seules : Sharpe 0,98 à 1,44, drawdown 4,7 à 28,6 %. Cinq stratégies à poids égaux : Sharpe 1,77, drawdown 10,8 %. Poids inverse de la volatilité : Sharpe 2,01, drawdown 7,4 % (poids calculés sur la même période : optimiste, non appliqué ; le dimensionnement par ATR prend déjà la volatilité en compte).

**Limites** : une seule période (2 à 4 ans, dominée par un marché baissier récent), échantillon de trades modeste pour les stratégies 1 j, aucune garantie de tenue hors échantillon.

**Serveur 24 h/24 (v2)** : santé (dernier passage, erreurs de données), liste « près du signal », alertes de dérive (8 pertes d'affilée, PF < 0,7 sur 20 trades, drawdown ≥ 10 %) et notifications push (clés VAPID générées et gardées côté serveur ; service worker séparé `/axon/push-sw.js`). Le backtest de la page utilise une liste FIXE de 12 cryptos (BTC, ETH, SOL, XRP, DOGE, BNB, AVAX, LINK, SUI, ADA, LTC, HYPE).
