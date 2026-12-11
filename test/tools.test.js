/* Node tests for the free-tool calculators (no browser needed).
 * Run: node tests/test_tools.js
 */
const T = require('../js/tools.js');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('PASS  ' + name + (detail ? '  (' + detail + ')' : ''));
  else { failures++; console.log('FAIL  ' + name + '  ' + (detail || '')); }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

/* ---- series parsing ------------------------------------------------- */
const dated = T.parseSeries('date,equity\n2026-01-02,10000000\n2026-02-02,12000000\n2026-03-02,9000000\n2026-04-02,10000000\n2026-05-02,12500000');
check('series: 5 points, header skipped', dated.points.length === 5, String(dated.points.length));
check('series: dates parsed', dated.points[0].d !== null && dated.points[4].d > dated.points[0].d);
const plain = T.parseSeries('10000000\n10400000\n9600000\n11200000');
check('series: plain values parsed', plain.points.length === 4 && plain.points[2].v === 9600000);

/* ---- 1. MDD --------------------------------------------------------- */
const m = T.maxDrawdown(dated.points);
check('mdd: -25%', near(m.dd, -0.25, 1e-9), (m.dd * 100).toFixed(3));
check('mdd: peak 12,000,000', m.peakV === 12000000, String(m.peakV));
check('mdd: recovery gain +33.33%', near(m.recoveryGain, 1 / 3, 1e-9));
check('mdd: recovered to a new high', m.recovered === true);
check('mdd: recovery days 61', near(m.recoveryDays, 61, 0.01), String(m.recoveryDays));
check('mdd: current drawdown 0 (ends at a new high)', near(m.currentDd, 0, 1e-9));
const pt = T.peakTrough(12000000, 9000000);
check('peak/trough: -25%', near(pt.dd, -0.25, 1e-9));
check('peak/trough: rejects trough above peak', T.peakTrough(100, 120) === null);
check('recovery table: -50% needs +100%', near(T.recoveryTable()[6].gain, 1, 1e-9));

/* ---- 2. trading cost ------------------------------------------------ */
const c = T.tradingCost({ capital: '10000000', sizePct: '100', tradesPerMonth: '100', commission: '1.5', tax: '20', slippage: '5' });
check('cost: 33 bps per round trip', near(c.bps, 33, 1e-9), String(c.bps));
check('cost: 33,000 per round trip', near(c.costPerTrip, 33000, 0.01), String(c.costPerTrip));
check('cost: 39,600,000 per year', near(c.annualCost, 39600000, 0.01), String(c.annualCost));
check('cost: 396% of capital per year', near(c.annualCostPct, 3.96, 1e-9), String(c.annualCostPct));
check('cost: break-even 0.33% per trade', near(c.breakevenGrossPct, 0.33, 1e-9));
check('cost: frequency table has 6 rows', c.table.length === 6);
const cg = T.tradingCost({ capital: '10000000', sizePct: '100', tradesPerMonth: '10', commission: '1.5', tax: '20', slippage: '5', grossPct: '1' });
check('cost: net per trade after 33bp cost', near(cg.gross.netPerTrip, 100000 - 33000, 0.01), String(cg.gross.netPerTrip));
check('cost: cost share of gross profit', near(cg.gross.costShare, 0.33, 1e-6), String(cg.gross.costShare));
check('cost: rejects empty capital', T.tradingCost({}) === null);

/* ---- 3. profit factor ----------------------------------------------- */
const p = T.profitFactorFromStats({ wins: '60', losses: '40', avgWin: '1250', avgLoss: '800' });
check('pf: 100 trades', p.n === 100, String(p.n));
check('pf: 60% win rate', near(p.winRate, 0.6, 1e-9));
check('pf: payoff 1.5625', near(p.payoff, 1.5625, 1e-9), String(p.payoff));
check('pf: profit factor 2.34375', near(p.profitFactor, 2.34375, 1e-9), String(p.profitFactor));
check('pf: expectancy 430 per trade', near(p.expectancy, 430, 1e-9), String(p.expectancy));
check('pf: break-even win rate 0.3902', near(p.breakevenWinRate, 1 / 2.5625, 1e-9));
const pl = T.profitFactorFromList(T.parseNumberList('1250,-800,640,-420').values);
check('pf list: 4 trades parsed', pl.n === 4, String(pl.n));
check('pf list: gross profit 1890', near(pl.grossProfit, 1890, 1e-9));
check('pf list: reject empty', T.profitFactorFromList([]) === null);
const inf = T.profitFactorFromStats({ wins: '5', losses: '0', avgWin: '100', avgLoss: '100' });
check('pf: no losses -> infinity', inf.profitFactor === Infinity);

/* ---- 4. overfitting ------------------------------------------------- */
const of1 = T.overfittingCheck({ trades: '250', params: '4', trials: '8', isReturn: '60', oosReturn: '', top5Share: '40', months: '30' });
check('overfit: score 30 (moderate)', of1.score === 30, String(of1.score));
check('overfit: trades per parameter 62.5', near(of1.tradesPerParam, 62.5, 1e-9));
check('overfit: neutral credit when OOS missing', of1.items.filter(i => i.key === 't4.iOos')[0].points === 10);
const of2 = T.overfittingCheck({ trades: '20', params: '8', trials: '200', isReturn: '120', oosReturn: '-10', top5Share: '85', months: '4' });
check('overfit: weak record scores very high', of2.band === 'veryHigh', of2.score + ' / ' + of2.band);
check('overfit: score capped at 100', of2.score <= 100, String(of2.score));
check('overfit: negative retention detected', of2.retention < 0, String(of2.retention));
check('overfit: rejects empty trades', T.overfittingCheck({}) === null);

/* ---- 5. pf grid ------------------------------------------------------ */
const grid = T.pfGrid();
check('pf grid: 5 win rates x 5 payoffs', grid.length === 5 && grid[0].cells.length === 5);
check('pf grid: 50% / 2:1 is 2.0', near(grid[2].cells[3].pf, 2, 1e-9));

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'ALL TOOL TESTS PASSED'));
process.exit(failures ? 1 : 0);
