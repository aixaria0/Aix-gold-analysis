# Aix Gold Analysis

**CHIMERA** is a browser-based gold-market dashboard for exploring the price of a troy ounce, the liquidity behind recent moves, and scenarios across multiple time horizons.

Created by **Aria Fani (AixAria)**. [GitHub profile](https://github.com/aixaria0)

[راهنمای فارسی](README.fa.md) · [Open the dashboard](https://sunaria.si/Aix-gold-analysis/) · [Report an issue](https://github.com/aixaria0/Aix-gold-analysis/issues) · [MIT license](LICENSE)

## Using the dashboard

The header shows the composite price estimate and the count of recently received feeds. Select **EN** or **فا** to switch between English and Persian. The browser remembers your language.

| View | What it shows |
| --- | --- |
| Gold chart | Candlesticks from 1 minute to 1 day, with EMA and VWAP overlays. |
| Scenario desk | Directional model output, estimated entry, stop and target levels, and a selected forecast horizon. |
| Tools and detail | Merged venue books, recent trades, venue spreads, order-flow indicators, and liquidity alerts. |
| Forecast tracking | Projected paths, percentile bands, and observed outcomes within the current browser session. |

The forecast engine combines trend, volatility, order flow, and venue agreement. Outputs are research scenarios. They carry no independent calibration or performance guarantee.

## Market data

| Input | Sources | How it is used |
| --- | --- | --- |
| Spot and indicative quotes | Gold API, Standard Bullion, and Biquote / MT5 | Spot references and dealer or broker bid/ask when available. |
| Tokenized gold | Coinbase, Kraken, OKX, Bitfinex, Bitstamp, Gemini, and Gate | PAXG or XAUT trades and books where a venue publishes the relevant pair. Some venues quote in USDT. |
| Candle history | Coinbase, Kraken, OKX, and Bitstamp | PAXG candles with provider fallback. Incoming composite quotes update the latest chart bars. |

The dashboard combines spot references and tokenized-gold observations into a composite estimate. Their prices can diverge. Feed activity reflects recent receipt in the browser, and individual upstream quotes may be delayed. Venue access depends on your network, region, and the provider's browser-access policy. The forecast pauses when recent quotes are unavailable. These public feeds and the website are provided for research and education.

## Run locally

Use Node.js 24 or later. Node.js 22 is also supported from 22.13 onward.

```bash
git clone https://github.com/aixaria0/Aix-gold-analysis.git
cd Aix-gold-analysis
npm ci
npm run dev
```

Open the local URL printed by Vite. The app connects directly to public feeds and requires no API keys, database, or account setup.

```bash
npm run check    # ESLint, TypeScript, and production build
npm run preview  # Serve the production build locally
```

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/main.tsx` | Browser entry point. |
| `src/components/terminal/` | Dashboard, charts, and market-analysis panels. |
| `src/lib/feeds/` | Public REST and WebSocket adapters, history fallback, and feed health. |
| `src/lib/engine/` | Price aggregation, technical indicators, order-flow analysis, and forecasts. |
| `src/lib/store.ts` | Market state, feed lifecycle, forecast tracking, and interval selection. |
| `public/` | Site assets. |
| `.github/workflows/pages.yml` | Build verification and GitHub Pages deployment. |

## Deployment

GitHub Actions verifies pull requests to `main` and publishes the `dist/` artifact on pushes to `main`. Vite generates relative asset URLs so the dashboard runs at the project path under `sunaria.si`. The Pages project inherits that domain from the account's user site.

## License

Project code and documentation are released under the [MIT License](LICENSE). Market data remains subject to each provider's terms.
