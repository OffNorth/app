# AXON — Rapport d'ingénierie final

Terminal crypto de type Bloomberg, intégré au site Marches (`/axon.html`), **papier uniquement**, sans donnée inventée.

## 1. Ce qui est livré
- **Socle + graphiques** : watchlist (179 perps Hyperliquid), graphique Lightweight Charts (types, indicateurs, dessins, alertes, comparaison), vues NORM / HEAT / DEPTH, carnet d'ordres, comparaison inter-plateformes (XVEN), palette de commandes, espaces de travail, mobile (colonne unique + navigation basse).
- **Flux et liquidations** : CVD / delta / gros trades (Hyperliquid), liquidations OKX (REST + WebSocket) avec drapeau de couverture partielle.
- **On-chain** : stablecoins (DefiLlama), Bitcoin (mempool.space), Ethereum (RPC public). Suivi de baleines : *désactivé* (aucune source gratuite fiable).
- **Clawd** (mascotte animée) : agent papier à règles fixes, patrouille lente, détours d'exploration (autres graphiques, flux, liquidations, on-chain, tendances 1 h/4 h, actualités) avec une donnée réelle sourcée à chaque fois. Bulles de pensée, humeur, son optionnel, export CSV, démarrage automatique.
- **Cinq stratégies de tendance**, une par compte fictif de 100 000 $ : momentum 30 j, EMA 50/200, Donchian 40 j (4 h), Supertrend, EMA 20/50 (1 j). Classement, courbes d'équité, drawdown, profit factor.
- **Backtest** intégré (30 j en 15 min, 2,3 ans en 4 h, 4 ans en 1 j) avec deux moitiés d'historique.
- **Serveur 24 h/24** : fonction Supabase `axon-agent` + `pg_cron` (5 min), table `axon_paper`.

## 2. Ce qui a été testé
- 27 tests automatiques (`npm test`) : indicateurs contre références indépendantes, bougies, WebSocket, scanner, treemap, OKX/liquidations/flux, on-chain, agent, backtest sans regard vers l'avenir, consensus/filtre, **identité des signaux entre la page et la copie serveur**.
- Navigateur réel (Chromium) sur données réelles : démarrage, patrouille, backtest, mobile, clavier, accessibilité axe-core, charge (60 s : tas stable 17 Mo).
- Production vérifiée avec la vraie CSP.

## 3. Résultats de la recherche de stratégies (honnêtes)
- 141 combinaisons testées sur 12 cryptos, ~833 jours. **Seul le suivi de tendance passe** (profit factor 1,2 à 2,6, R moyen +0,1 à +0,8 par trade selon la stratégie) ; **tout le contre-tendance échoue** ; funding, cross-sectionnel, paire ETH/BTC et saisonnalité : rien.
- Avantage faible, un seul facteur sous plusieurs formes, une seule période de marché, 141 tests (quelques réussites dues au hasard possibles). **Aucune rentabilité future n'est démontrée.**
- Les stratégies 15 min d'origine (repli, cassure, retour à la moyenne, financement, cascade, consensus) sont retirées du direct.

## 4. Ce qui reste ouvert ou bloqué
- Rentabilité réelle du serveur : attendre des dizaines de trades (semaines).
- Baleines, footprint, options, prévisions : non faits (sources ou preuves manquantes).
- Exécution réelle : non construite, par politique (il faudrait : clé « trade seulement » côté serveur, petit capital, limites, coupe-circuit, accord explicite).
- Accessibilité : audit automatique fait ; test avec un vrai lecteur d'écran non fait ; un avertissement `region` mineur subsiste.
- Copie serveur à resynchroniser à la main si une stratégie change (un test détecte la dérive).

## 5. Fichiers principaux
`public/axon.html`, `public/axon/main.js`, `public/axon/chart.js`, `public/axon/lib/*` (dont `agent.js`), `supabase/functions/axon-agent/*`, `test/axon.test.mjs`, `docs/AXON_*.md`.

## 6. Sécurité et politique
Papier uniquement ; aucune clé d'échange ni d'IA dans le site ; exécution réelle absente ; arrêt du serveur : `select cron.unschedule('axon-paper-tick');`.
