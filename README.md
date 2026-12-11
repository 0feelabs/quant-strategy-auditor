# QUANT STRATEGY AUDITOR

**A dependency-free, browser-side audit of a trading record or backtest.** Drop in a CSV of executions, closed trades or an equity curve and get net return, CAGR, maximum drawdown, recovery time, win rate, profit factor, monthly and yearly returns, a cost stress test at 1.5× and 2× fees/tax/slippage, and a transparent robustness checklist.

The file never leaves the browser: there is no upload endpoint, no account and no analytics on file contents.

- **Live demo:** <https://quant-auditor.pages.dev>
- **Sample in one click:** <https://quant-auditor.pages.dev/?sample=executions>
- **Free calculators:** [MDD](https://quant-auditor.pages.dev/mdd-calculator) · [trading cost](https://quant-auditor.pages.dev/trading-cost-calculator) · [profit factor](https://quant-auditor.pages.dev/profit-factor-calculator) · [overfitting](https://quant-auditor.pages.dev/overfitting-checker) · [CSV analyzer](https://quant-auditor.pages.dev/csv-backtest-analyzer)

Analysis software only. It does not advise, recommend, forecast or trade, and it cannot connect to a broker.

## What is in this repository

```
index.html                  landing page + full auditor
mdd-calculator.html         free MDD / recovery calculator
trading-cost-calculator.html
profit-factor-calculator.html
overfitting-checker.html
csv-backtest-analyzer.html  browser-side summary + hand-off to the full audit
js/engine.js                the analysis engine (browser + Node, zero dependencies)
js/tools.js                 arithmetic behind the five free calculators (pure functions)
js/i18n.js, js/tools-i18n.js  English / Korean strings
js/app.js                   UI, SVG charts, CSV file handling
samples/*.csv               one anonymised execution log, its closed-trade form, and an equity curve
test/*.test.js              Node tests for the engine and the calculators
```

The site is plain static files: host the repository root on any static host (GitHub Pages, Cloudflare Pages, S3, nginx). There is no build step.

## Quick start

```bash
git clone https://github.com/c01082234679-commits/quant-strategy-auditor.git
cd quant-strategy-auditor
python3 -m http.server 8000     # then open http://localhost:8000
npm test                        # engine + calculator tests (Node 18+)
```

## The engine

`js/engine.js` exposes one object, `QSA`, on `window` and as a CommonJS module:

```js
const QSA = require('./js/engine.js');

const result = QSA.analyze({
  text: csvText,          // the CSV as a string
  capital: 10000000,      // starting capital (optional for equity curves)
  format: 'auto',         // 'auto' | 'fills' | 'closed' | 'equity'
  commissionBps: 1.5,     // per side, used only when the file has no fee column
  taxBps: 20,             // sell side
  slippageBps: 5,         // per side
  pnlIsGross: false       // for closed trades with a PnL column
});

result.ok;                // false + result.errors when the file cannot be read
result.core.totalReturn;  // 0.018
result.core.cagr;         // annualised, null when not computable
result.core.mdd;          // -0.0264
result.stats.profitFactor;
result.stress;            // [{mult:1}, {mult:1.5}, {mult:2}] each with return, MDD, PF
result.score;             // additive robustness checklist, item by item
```

Other exports: `parseCSV`, `detectColumns`, `detectFormat`, `parseDate`, `summaryCSV`, and `QSTools` (the calculator math) from `js/tools.js`.

### Accepted CSV shapes

| Shape | Required columns | Notes |
|---|---|---|
| Executions | `date, side, qty, price` | optional `symbol, fee, tax, slippage`. FIFO round trips, long and short |
| Closed trades | `entry_date, exit_date, entry_price, exit_price, qty` or `exit_date, pnl` | a `PnL` column may be net or gross |
| Equity curve | `date, equity` | return and risk only; no per-trade statistics |

Column names are matched in **English and Korean** (`날짜, 종목, 구분, 수량, 단가, 수수료`), the delimiter may be comma, semicolon or tab, and numbers may carry thousands separators or currency signs.

### Metric definitions

| Metric | Definition |
|---|---|
| Net return | final equity ÷ starting capital − 1 |
| CAGR | (final ÷ start)^(365.25 ÷ days) − 1; flagged as unreliable under 90 days |
| Max drawdown | largest peak-to-trough fall, as a fraction of the preceding peak |
| Recovery | trough → first point at or above the old peak |
| Profit factor | gross profit ÷ \|gross loss\| |
| Payoff ratio | average win ÷ \|average loss\| |
| Expectancy | win rate × average win − loss rate × average loss |
| Cost stress | every recorded or modelled cost × 1.0 / 1.5 / 2.0, recomputed end to end |
| Robustness score | additive: sample 20 + PF at 2× costs 25 + return retained at 2× costs 20 + drawdown 20 + profit concentration 15 |

A component that cannot be measured from the supplied file gets a neutral half credit, marked `≈`, rather than a silent zero. The score is a checklist, not a rating or a probability.

### The free calculators

`js/tools.js` exports pure functions — no DOM needed:

```js
const T = require('./js/tools.js');
T.maxDrawdown(T.parseSeries(text).points);   // dd, recoveryDays, longestUnderwaterDays, currentDd
T.tradingCost({ capital, sizePct, tradesPerMonth, commission, tax, slippage, grossPct });
T.profitFactorFromStats({ wins, losses, avgWin, avgLoss });
T.overfittingCheck({ trades, params, trials, isReturn, oosReturn, top5Share, months });
```

## Tests

```bash
npm test
```

The engine tests check the sample execution log (230 fills → 115 round trips, +1.797%, MDD −2.637%, PF 1.193, 2× cost return +0.329%), the same record expressed as closed trades, an 11-year equity curve, Korean headers, a PnL-only file and a malformed file. The tool tests check the drawdown arithmetic, the 33 bps round-trip cost model, profit factor and the overfitting checklist.

## Privacy

Parsing and arithmetic run in the browser with the FileReader API. The only thing stored is the language choice (`localStorage`). The sample CSVs are anonymised simulated data. Nothing about a visitor's file is transmitted, logged or analysed.

## Embed a badge (optional)

If the tool was useful, this snippet says what produced the numbers and links back. It is a statistical summary, not a certification, and must not be presented as review by a financial institution, regulator or exchange.

```markdown
[![Statistical Audit Summary — QUANT STRATEGY AUDITOR](https://quant-auditor.pages.dev/badge.svg)](https://quant-auditor.pages.dev/)
```

## License

MIT — see [LICENSE](LICENSE). The MIT license covers the code in this repository. It does not grant rights to any third party's market data; you are responsible for having the right to use the records you analyse.

## Disclaimer

This is analysis software. It describes a historical record that the user supplies. It is not investment advice, not a recommendation to buy or sell any security, and not a forecast. Past performance does not guarantee future results. Costs, taxes and execution quality differ by broker, market and size.
