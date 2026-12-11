/* Node test harness for the QSA engine (no browser needed).
 * Run: node tests/test_engine.js
 */
const fs = require('fs');
const path = require('path');
const QSA = require('../js/engine.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, 'samples', f), 'utf8');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('PASS  ' + name + (detail ? '  (' + detail + ')' : ''));
  else { failures++; console.log('FAIL  ' + name + '  ' + (detail || '')); }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

/* ---- 1. executions -------------------------------------------------- */
const r1 = QSA.analyze({ text: read('sample_executions.csv'), capital: 10000000 });
console.log('\n== EXECUTIONS ==');
console.log(JSON.stringify({
  fmt: r1.format, ok: r1.ok, cols: r1.columns, rows: r1.rowCount, skipped: r1.skipped,
  trades: r1.stats && r1.stats.n, winRate: r1.stats && r1.stats.winRate,
  pf: r1.stats && r1.stats.profitFactor, total: r1.core.totalReturn, mdd: r1.core.mdd,
  cost: r1.costTotal, gross: r1.grossTotal, share: r1.costShare,
  stress: r1.stress && r1.stress.map(s => [s.mult, +(s.totalReturn * 100).toFixed(2), +s.mdd.toFixed(4)]),
  score: r1.score, flags: r1.flags.map(f => f.key),
  months: r1.monthly.slice(0, 4)
}, null, 1));

check('executions: 115 round trips', r1.stats.n === 115, String(r1.stats.n));
check('executions: net total +1.80%', near(r1.core.totalReturn * 100, 1.797, 0.01), (r1.core.totalReturn * 100).toFixed(3));
check('executions: MDD ~ -2.64%', near(r1.core.mdd * 100, -2.637, 0.02), (r1.core.mdd * 100).toFixed(3));
check('executions: profit factor ~1.193', near(r1.stats.profitFactor, 1.1934, 0.002), String(r1.stats.profitFactor));
check('executions: cost total ~146295', near(r1.costTotal, 146295, 5), String(r1.costTotal));
check('executions: 2x stress total ~0.33%', near(r1.stress[2].totalReturn * 100, 0.329, 0.05), (r1.stress[2].totalReturn * 100).toFixed(3));
check('executions: no open lots', r1.openQty === 0, String(r1.openQty));

/* ---- 2. closed trades (same trades expressed as rows) ---------------- */
const r2 = QSA.analyze({ text: read('sample_closed_trades.csv'), capital: 10000000 });
console.log('\n== CLOSED ==');
console.log(JSON.stringify({
  fmt: r2.format, ok: r2.ok, trades: r2.stats && r2.stats.n, pf: r2.stats && r2.stats.profitFactor,
  total: r2.core.totalReturn, mdd: r2.core.mdd, stress: r2.stress && r2.stress.map(s => [s.mult, s.totalReturn])
}, null, 1));
check('closed: 115 trades', r2.stats.n === 115, String(r2.stats && r2.stats.n));
check('closed: same net total as executions', near(r2.core.totalReturn * 100, r1.core.totalReturn * 100, 0.001), (r2.core.totalReturn * 100).toFixed(4));

/* ---- 3. equity curve ------------------------------------------------- */
const r3 = QSA.analyze({ text: read('sample_equity_curve.csv'), capital: 10000000 });
console.log('\n== EQUITY ==');
console.log(JSON.stringify({
  fmt: r3.format, ok: r3.ok, points: r3.equity.length, total: r3.core.totalReturn,
  cagr: r3.core.cagr, mdd: r3.core.mdd, years: r3.core.years,
  recovery: r3.core.recoveryDays, score: r3.score.total
}, null, 1));
check('equity: detected', r3.format === 'equity' && r3.ok);
check('equity: >2500 points', r3.equity.length > 2500, String(r3.equity.length));
check('equity: CAGR between 5% and 40%', r3.core.cagr > 0.05 && r3.core.cagr < 0.40, (r3.core.cagr * 100).toFixed(2) + '%');

/* ---- 4. Korean headers, semicolon-free comma numbers ------------------ */
const ko = `날짜,종목,구분,수량,단가,수수료\n2024-01-02,A,매수,"100","10,000",15\n2024-02-02,A,매도,"100","11,000",16\n2024-03-04,B,매수,50,20000,10\n2024-03-20,B,매도,50,18000,9\n2024-04-01,A,매수,100,12000,18\n2024-05-01,A,매도,100,12500,19`;
const r4 = QSA.analyze({ text: ko, capital: 1000000 });
console.log('\n== KOREAN HEADERS ==');
console.log(JSON.stringify({ fmt: r4.format, ok: r4.ok, cols: r4.columns, trades: r4.stats && r4.stats.n, total: r4.core.totalReturn }, null, 1));
check('korean: 3 trades parsed', r4.stats && r4.stats.n === 3, String(r4.stats && r4.stats.n));
check('korean: total return > 0', r4.core.totalReturn > 0, String(r4.core.totalReturn));

/* ---- 5. PnL-only closed trades -------------------------------------- */
const pnl = `exit_date,symbol,pnl,fee\n2024-01-05,AAA,120,2\n2024-02-05,AAA,-80,2\n2024-03-05,AAA,300,2\n2024-04-05,AAA,-40,2`;
const r5 = QSA.analyze({ text: pnl, capital: 10000 });
console.log('\n== PNL ONLY ==');
console.log(JSON.stringify({ ok: r5.ok, fmt: r5.format, n: r5.stats && r5.stats.n, total: r5.core.totalReturn, stress: r5.stress && r5.stress.length }, null, 1));
check('pnl-only: 4 trades', r5.stats.n === 4, String(r5.stats && r5.stats.n));
check('pnl-only: net +300', near(r5.core.netProfit, 300, 0.01), String(r5.core.netProfit));

/* ---- 6. malformed input --------------------------------------------- */
const bad = QSA.analyze({ text: 'a,b,c\n1,2,3', capital: 1000 });
check('malformed: rejected with an error', bad.ok === false && bad.errors.length > 0, JSON.stringify(bad.errors));

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'ALL TESTS PASSED'));
process.exit(failures ? 1 : 0);
