/* QUANT STRATEGY AUDITOR — free tool calculators.
   Pure arithmetic on numbers the visitor types. No network, no storage of inputs.
   Usable in Node (module.exports) for tests and in the browser (window.QSTools).
   Nothing here gives investment advice; every output is a description of the
   numbers that were entered. */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Small number / text helpers
   * ------------------------------------------------------------------ */
  function toNum(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim();
    if (!s) return NaN;
    var neg = /^\(.*\)$/.test(s);
    s = s.replace(/[()]/g, '').replace(/[,\s]/g, '')
      .replace(/[₩$€£¥₿]/g, '').replace(/%$/, '').replace(/^\+/, '');
    if (s === '' || s === '-' || s === '—') return NaN;
    var n = parseFloat(s);
    if (isNaN(n)) return NaN;
    return neg ? -n : n;
  }

  function round(v, d) {
    var p = Math.pow(10, d || 0);
    return Math.round(v * p) / p;
  }

  /* ------------------------------------------------------------------ *
   * Input parsing
   * ------------------------------------------------------------------ */
  function looksLikeDate(tok) {
    return /^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?/.test(tok) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(tok);
  }

  function parseSeries(text) {
    var pts = [], skipped = 0;
    var lines = String(text || '').split(/\r\n|\n|\r/);
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].trim();
      if (!raw) continue;
      var whole = toNum(raw);
      if (!looksLikeDate(raw) && isFinite(whole)) { pts.push({ t: i, v: whole, d: null }); continue; }
      var parts = raw.indexOf(',') !== -1 || raw.indexOf(';') !== -1 || raw.indexOf('\t') !== -1
        ? raw.split(/[,;\t]+/) : raw.split(/\s+/);
      var value = NaN, t = null;
      for (var j = parts.length - 1; j >= 0; j--) {
        if (looksLikeDate(String(parts[j]).trim())) continue;
        var n = toNum(parts[j]);
        if (isFinite(n)) { value = n; break; }
      }
      if (!isFinite(value)) { skipped++; continue; }
      for (var k = 0; k < parts.length; k++) {
        var tok = String(parts[k]).trim();
        if (looksLikeDate(tok)) {
          var ms = Date.parse(tok.replace(/\./g, '-').replace(/\//g, '-'));
          if (!isNaN(ms)) t = ms;
          break;
        }
      }
      pts.push({ t: t === null ? i : t, v: value, d: t });
    }
    return { points: pts, skipped: skipped };
  }

  function parseNumberList(text) {
    var out = [], skipped = 0;
    var raw = String(text || '').split(/[\r\n;]+/);
    for (var i = 0; i < raw.length; i++) {
      var line = raw[i].trim();
      if (!line) continue;
      var cells = line.split(/[,\t]+/);
      for (var j = 0; j < cells.length; j++) {
        var c = cells[j].trim();
        if (!c) continue;
        var n = toNum(c);
        if (isFinite(n)) out.push(n); else skipped++;
      }
    }
    return { values: out, skipped: skipped };
  }

  /* ------------------------------------------------------------------ *
   * 1 — Maximum drawdown
   * ------------------------------------------------------------------ */
  function maxDrawdown(points) {
    if (!points || points.length < 2) return null;
    var peak = points[0].v, peakT = points[0].t, peakIdx = 0;
    var best = 0, bestPeakT = points[0].t, bestPeakV = points[0].v, bestPeakIdx = 0,
      troughT = points[0].t, troughIdx = 0, troughV = points[0].v;
    for (var i = 1; i < points.length; i++) {
      var v = points[i].v;
      if (v > peak) { peak = v; peakT = points[i].t; peakIdx = i; }
      var dd = peak > 0 ? v / peak - 1 : 0;
      if (dd < best) {
        best = dd; bestPeakT = peakT; bestPeakV = peak; bestPeakIdx = peakIdx;
        troughT = points[i].t; troughIdx = i; troughV = v;
      }
    }
    // recovery: first point after the trough at or above the pre-drawdown peak
    var recIdx = -1;
    for (var r = troughIdx + 1; r < points.length; r++) {
      if (points[r].v >= bestPeakV) { recIdx = r; break; }
    }
    // longest underwater run
    var runPeak = points[0].v, runStart = 0, longest = 0, longestStart = 0, longestEnd = 0;
    for (var u = 0; u < points.length; u++) {
      if (points[u].v >= runPeak) { runPeak = points[u].v; runStart = u; }
      else if (u - runStart > longest) { longest = u - runStart; longestStart = runStart; longestEnd = u; }
    }
    var allPeak = points[0].v;
    for (var p = 0; p < points.length; p++) if (points[p].v > allPeak) allPeak = points[p].v;
    var dated = points[0].d !== null && points[0].d !== undefined;
    function span(a, b) {
      if (a === null || b === null || a === undefined || b === undefined) return null;
      return (b - a) / 86400000;
    }
    return {
      points: points.length,
      dd: best,
      peakV: bestPeakV,
      troughV: troughV,
      peakT: bestPeakT,
      troughT: troughT,
      peakIdx: bestPeakIdx,
      troughIdx: troughIdx,
      decline: troughV - bestPeakV,
      recoveryGain: troughV > 0 ? bestPeakV / troughV - 1 : null,
      recovered: recIdx !== -1,
      recoveryT: recIdx === -1 ? null : points[recIdx].t,
      recoveryDays: recIdx === -1 ? (dated ? span(troughT, points[points.length - 1].t) : null)
        : (dated ? span(troughT, points[recIdx].t) : null),
      recoveryBars: recIdx === -1 ? points.length - 1 - troughIdx : recIdx - troughIdx,
      longestUnderwaterBars: longest,
      longestUnderwaterDays: dated ? span(points[longestStart].t, points[longestEnd].t) : null,
      currentDd: allPeak > 0 ? points[points.length - 1].v / allPeak - 1 : 0,
      dated: dated
    };
  }

  function peakTrough(peak, trough) {
    if (!isFinite(peak) || !isFinite(trough) || peak <= 0 || trough >= peak) return null;
    return {
      dd: trough / peak - 1,
      peakV: peak, troughV: trough,
      decline: trough - peak,
      recoveryGain: peak / trough - 1
    };
  }

  function recoveryTable(levels) {
    levels = levels || [5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90];
    return levels.map(function (p) {
      return { dd: -p / 100, gain: 1 / (1 - p / 100) - 1 };
    });
  }

  /* ------------------------------------------------------------------ *
   * 2 — Trading cost
   * ------------------------------------------------------------------ */
  function tradingCost(o) {
    o = o || {};
    var capital = toNum(o.capital);
    var sizePct = isFinite(toNum(o.sizePct)) ? toNum(o.sizePct) : 100;
    var tpm = Math.max(0, toNum(o.tradesPerMonth) || 0);
    var comm = Math.max(0, toNum(o.commission) || 0);
    var tax = Math.max(0, toNum(o.tax) || 0);
    var slip = Math.max(0, toNum(o.slippage) || 0);
    var gross = toNum(o.grossPct);
    if (!isFinite(capital) || capital <= 0) return null;

    var position = capital * sizePct / 100;
    var bps = comm * 2 + slip * 2 + tax;
    var perTrip = position * bps / 10000;
    var perYear = perTrip * tpm * 12;
    var out = {
      capital: capital, position: position, bps: bps,
      costPerTrip: perTrip,
      costPerTripPct: bps / 100,          // percent of position per round trip
      tradesPerYear: tpm * 12,
      annualCost: perYear,
      annualCostPct: perYear / capital,
      breakevenGrossPct: bps / 100,       // gross % per trade needed on the position
      sizePct: sizePct,
      gross: null
    };
    if (isFinite(gross)) {
      var grossPerTrip = position * gross / 100;
      var netPerTrip = grossPerTrip - perTrip;
      out.gross = {
        perTrip: grossPerTrip,
        netPerTrip: netPerTrip,
        netPerYear: netPerTrip * tpm * 12,
        grossPerYear: grossPerTrip * tpm * 12,
        costShare: grossPerTrip > 0 ? perTrip / grossPerTrip : null,
        netMarginPct: gross > 0 ? netPerTrip / grossPerTrip : null
      };
    }
    out.table = [10, 20, 50, 100, 200, 500].map(function (f) {
      var yearly = perTrip * f * 12;
      return { freq: f, annual: yearly, pct: yearly / capital };
    });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 3 — Profit factor
   * ------------------------------------------------------------------ */
  function profitFactorFromStats(o) {
    var wins = Math.max(0, Math.floor(toNum(o.wins) || 0));
    var losses = Math.max(0, Math.floor(toNum(o.losses) || 0));
    var aw = Math.abs(toNum(o.avgWin));
    var al = Math.abs(toNum(o.avgLoss));
    if (!wins && !losses) return null;
    if ((wins && !isFinite(aw)) || (losses && !isFinite(al))) return null;
    if (isFinite(aw) && aw <= 0 && wins > 0) return null;
    if (isFinite(al) && al <= 0 && losses > 0) return null;
    return pfSummary(wins, aw, losses, al);
  }

  function profitFactorFromList(values) {
    if (!values || values.length < 1) return null;
    var wins = 0, losses = 0, gp = 0, gl = 0;
    values.forEach(function (v) {
      if (v > 0) { wins++; gp += v; } else if (v < 0) { losses++; gl += Math.abs(v); }
    });
    if (!wins && !losses) return null;
    return pfSummary(wins, wins ? gp / wins : 0, losses, losses ? gl / losses : 0);
  }

  function pfSummary(wins, aw, losses, al) {
    var n = wins + losses;
    var gp = wins * aw, gl = losses * al;
    var winRate = n ? wins / n : null;
    var payoff = al > 0 ? aw / al : null;
    var expectancy = n ? (winRate * aw - (1 - winRate) * al) : null;
    var pf = gl > 0 ? gp / gl : (gp > 0 ? Infinity : null);
    return {
      n: n, wins: wins, losses: losses,
      winRate: winRate, avgWin: aw, avgLoss: al,
      grossProfit: gp, grossLoss: gl,
      payoff: payoff,
      expectancy: expectancy,
      expectancyR: al > 0 ? expectancy / al : null,
      profitFactor: pf,
      breakevenWinRate: payoff !== null && payoff > 0 ? 1 / (1 + payoff) : null,
      requiredPayoff: winRate !== null && winRate > 0 ? (1 - winRate) / winRate : null
    };
  }

  var PF_WIN_RATES = [0.30, 0.40, 0.50, 0.60, 0.70];
  var PF_PAYOFFS = [0.5, 1, 1.5, 2, 3];
  function pfGrid() {
    return PF_WIN_RATES.map(function (wr) {
      return {
        winRate: wr,
        cells: PF_PAYOFFS.map(function (p) {
          return { payoff: p, pf: (wr * p) / (1 - wr) };
        })
      };
    });
  }

  /* ------------------------------------------------------------------ *
   * 4 — Overfitting checklist
   * ------------------------------------------------------------------ */
  function overfittingCheck(o) {
    o = o || {};
    var trades = toNum(o.trades);
    if (!isFinite(trades) || trades < 0) return null;
    var params = toNum(o.params);
    var trials = toNum(o.trials);
    var isRet = toNum(o.isReturn);
    var oosRet = toNum(o.oosReturn);
    var top5 = toNum(o.top5Share);
    var months = toNum(o.months);

    var items = [], score = 0;

    // 1. sample size (20)
    var p1;
    if (trades < 30) p1 = 20; else if (trades < 100) p1 = 12; else if (trades < 300) p1 = 5; else p1 = 0;
    items.push({ key: 't4.iSample', points: p1, max: 20, value: trades, kind: 'trades' });

    // 2. trades per tuned parameter (20)
    var tpp = isFinite(params) && params > 0 ? trades / params : null;
    var p2;
    if (tpp === null) p2 = 10;
    else if (tpp < 10) p2 = 20;
    else if (tpp < 25) p2 = 12;
    else if (tpp < 50) p2 = 5;
    else p2 = 0;
    items.push({ key: 't4.iParams', points: p2, max: 20, value: tpp, kind: 'ratio', assessed: tpp !== null });

    // 3. variants tried (20)
    var p3;
    if (!isFinite(trials) || trials <= 0) p3 = 6;
    else if (trials <= 1) p3 = 0;
    else if (trials <= 5) p3 = 6;
    else if (trials <= 20) p3 = 12;
    else if (trials <= 100) p3 = 17;
    else p3 = 20;
    items.push({ key: 't4.iTrials', points: p3, max: 20, value: isFinite(trials) ? trials : null, kind: 'count', assessed: isFinite(trials) && trials > 0 });

    // 4. out-of-sample decay (20)
    var retention = null, p4;
    if (isFinite(isRet) && isFinite(oosRet)) {
      if (isRet !== 0) retention = oosRet / isRet;
      if (isRet <= 0) p4 = 10;
      else if (retention === null) p4 = 10;
      else if (retention < 0) p4 = 20;
      else if (retention < 0.3) p4 = 15;
      else if (retention < 0.6) p4 = 8;
      else if (retention < 0.8) p4 = 3;
      else p4 = 0;
    } else {
      p4 = 10;
    }
    items.push({ key: 't4.iOos', points: p4, max: 20, value: retention, kind: 'pct', assessed: retention !== null });

    // 5. profit concentration (10)
    var p5;
    if (!isFinite(top5)) p5 = 5;
    else if (top5 > 70) p5 = 10;
    else if (top5 > 50) p5 = 6;
    else if (top5 > 30) p5 = 3;
    else p5 = 0;
    items.push({ key: 't4.iConc', points: p5, max: 10, value: isFinite(top5) ? top5 / 100 : null, kind: 'pct', assessed: isFinite(top5) });

    // 6. length (10)
    var p6;
    if (!isFinite(months)) p6 = 5;
    else if (months < 6) p6 = 10;
    else if (months < 12) p6 = 7;
    else if (months < 24) p6 = 3;
    else p6 = 0;
    items.push({ key: 't4.iLength', points: p6, max: 10, value: isFinite(months) ? months : null, kind: 'months', assessed: isFinite(months) });

    items.forEach(function (it) { score += it.points; });
    var band = score < 20 ? 'low' : score < 40 ? 'moderate' : score < 60 ? 'high' : 'veryHigh';
    return {
      score: score, band: band, items: items,
      trades: trades, params: isFinite(params) ? params : null,
      tradesPerParam: tpp, retention: retention,
      trials: isFinite(trials) ? trials : null,
      months: isFinite(months) ? months : null
    };
  }

  /* ------------------------------------------------------------------ *
   * UI (browser only)
   * ------------------------------------------------------------------ */
  if (typeof document === 'undefined') {
    var apiNode = {
      toNum: toNum, parseSeries: parseSeries, parseNumberList: parseNumberList,
      maxDrawdown: maxDrawdown, peakTrough: peakTrough, recoveryTable: recoveryTable,
      tradingCost: tradingCost, profitFactorFromStats: profitFactorFromStats,
      profitFactorFromList: profitFactorFromList, pfGrid: pfGrid, overfittingCheck: overfittingCheck
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = apiNode;
    global.QSTools = apiNode;
    return;
  }

  var I = global.QSAi18n;
  var t = function (k, p) { return I.t(k, p); };
  var ko = function () { return I.lang === 'ko'; };
  var SYM = { KRW: 'KRW ', USD: '$', EUR: '€', JPY: '¥', USDT: 'USDT ', NONE: '' };

  function $(s) { return document.querySelector(s); }
  function val(s) { var e = $(s); return e ? e.value : ''; }
  function num(s) { return toNum(val(s)); }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtNum(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var dig = d === undefined ? 2 : d;
    return Number(v).toLocaleString(ko() ? 'ko-KR' : 'en-US', { minimumFractionDigits: dig, maximumFractionDigits: dig });
  }
  function fmtPct(v, d, signed) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var dig = d === undefined ? 2 : d;
    var s = (Math.abs(v) * 100).toFixed(dig);
    var sign = signed === false ? (v < 0 ? '−' : '') : (v > 0 ? '+' : v < 0 ? '−' : '');
    return sign + s + '%';
  }
  function money(v, cur) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var c = cur || 'KRW';
    var d = c === 'KRW' || c === 'JPY' ? 0 : 2;
    return (SYM[c] || '') + (v < 0 ? '−' : '') + fmtNum(Math.abs(v), d);
  }
  function daysText(d) {
    if (d === null || d === undefined || !isFinite(d)) return null;
    if (d < 1) return fmtNum(d * 24, 1) + (ko() ? '시간' : ' h');
    return fmtNum(d, d < 10 ? 1 : 0) + (ko() ? '일' : ' days');
  }
  function curSel() { var e = $('#costCurrency'); return e ? e.value : 'KRW'; }

  function kv(label, value, cls) {
    return '<div class="kv"><span>' + esc(label) + '</span><strong class="' + (cls || '') + '">' + value + '</strong></div>';
  }
  function err(msg) { return '<div class="calc-msg err">' + esc(msg) + '</div>'; }
  function msg(html) { return '<div class="calc-msg">' + html + '</div>'; }

  function applyLang() {
    document.documentElement.lang = I.lang;
    var list = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < list.length; i++) {
      list[i].textContent = t(list[i].getAttribute('data-i18n'));
    }
    var hl = document.querySelectorAll('[data-i18n-html]');
    for (var j = 0; j < hl.length; j++) {
      hl[j].innerHTML = t(hl[j].getAttribute('data-i18n-html'));
    }
    var ph = document.querySelectorAll('[data-i18n-placeholder]');
    for (var k = 0; k < ph.length; k++) {
      ph[k].setAttribute('placeholder', t(ph[k].getAttribute('data-i18n-placeholder')));
    }
    var btns = document.querySelectorAll('.lang button');
    for (var b = 0; b < btns.length; b++) {
      btns[b].setAttribute('aria-pressed', String(btns[b].getAttribute('data-lang') === I.lang));
    }
  }

  /* ---------------- each calculator ---------------- */
  function drawRecoveryTable() {
    var host = $('#mddTable');
    if (!host) return;
    var rows = recoveryTable().map(function (r) {
      return '<tr><td class="num">' + (r.dd * 100).toFixed(0) + '%</td><td class="num pos">+' +
        (r.gain * 100).toFixed(1) + '%</td></tr>';
    }).join('');
    host.innerHTML = '<table><thead><tr><th>' + t('t1.tblDd') + '</th><th class="num">' +
      t('t1.tblGain') + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function runMdd() {
    var out = $('#mddOut');
    drawRecoveryTable();
    if (!out) return;
    var mode = (document.querySelector('input[name="mddMode"]:checked') || {}).value || 'series';
    if (mode === 'peak') {
      var r = peakTrough(num('#mddPeak'), num('#mddTrough'));
      if (!r) { out.innerHTML = err(t('t1.errPeak')); return; }
      out.innerHTML = [
        '<div class="calc-big"><span>' + esc(t('t1.rMdd')) + '</span><strong class="neg">' + fmtPct(r.dd, 2, false) + '</strong></div>',
        kv(t('t1.rDecline'), money(r.decline, curSel())),
        kv(t('t1.rPeak'), money(r.peakV, curSel())),
        kv(t('t1.rTrough'), money(r.troughV, curSel())),
        kv(t('t1.rRecover'), '<span class="pos">' + fmtPct(r.recoveryGain, 2) + '</span>'),
        '<p class="calc-note">' + esc(t('tc.local')) + '</p>'
      ].join('');
      return;
    }
    var parsed = parseSeries(val('#mddSeries'));
    if (parsed.points.length < 2) { out.innerHTML = err(t('t1.errSeries')); return; }
    var m = maxDrawdown(parsed.points);
    if (!m) { out.innerHTML = err(t('t1.errSeries')); return; }
    var rec = m.recovered
      ? (m.recoveryDays !== null && m.recoveryDays !== undefined ? daysText(m.recoveryDays) : fmtNum(m.recoveryBars, 0) + ' ' + t('t1.bars'))
      : esc(t('t1.notRecovered'));
    var uw = m.longestUnderwaterDays !== null && m.longestUnderwaterDays !== undefined
      ? daysText(m.longestUnderwaterDays) : fmtNum(m.longestUnderwaterBars, 0) + ' ' + t('t1.bars');
    out.innerHTML = [
      '<div class="calc-big"><span>' + esc(t('t1.rMdd')) + '</span><strong class="neg">' + fmtPct(m.dd, 2, false) + '</strong></div>',
      kv(t('t1.rPeak'), money(m.peakV, curSel())),
      kv(t('t1.rTrough'), money(m.troughV, curSel())),
      kv(t('t1.rDecline'), money(m.decline, curSel())),
      kv(t('t1.rRecover'), '<span class="pos">' + fmtPct(m.recoveryGain, 2) + '</span>'),
      kv(t('t1.rRecovery'), rec),
      kv(t('t1.rUnderwater'), uw),
      kv(t('t1.rCurrent'), fmtPct(m.currentDd, 2, false)),
      '<p class="calc-note">' + esc(t('tc.local')) + '</p>'
    ].join('');
  }

  function runCost() {
    var out = $('#costOut');
    if (!out) return;
    var r = tradingCost({
      capital: val('#costCapital'), sizePct: val('#costSize'), tradesPerMonth: val('#costTrades'),
      commission: val('#costComm'), tax: val('#costTax'), slippage: val('#costSlip'),
      grossPct: val('#costGross')
    });
    if (!r) { out.innerHTML = err(t('tc.error')); return; }
    var cur = curSel();
    var rows = r.table.map(function (row) {
      return '<tr><td class="num">' + fmtNum(row.freq, 0) + '</td><td class="num">' + money(row.annual, cur) +
        '</td><td class="num ' + (row.pct > 0.3 ? 'neg' : '') + '">' + fmtPct(row.pct, 1, false) + '</td></tr>';
    }).join('');
    var extra = '';
    if (r.gross) {
      extra = '<div class="calc-sub">' +
        kv(t('r.netPerTrade'), '<span class="' + (r.gross.netPerTrip >= 0 ? 'pos' : 'neg') + '">' + money(r.gross.netPerTrip, cur) + '</span>') +
        kv(t('r.annualNet'), '<span class="' + (r.gross.netPerYear >= 0 ? 'pos' : 'neg') + '">' + money(r.gross.netPerYear, cur) + '</span>') +
        kv(t('r.costShare'), r.gross.costShare === null ? '—' : fmtPct(r.gross.costShare, 0, false)) +
        '</div>';
    }
    out.innerHTML = [
      '<div class="calc-big"><span>' + esc(t('r.annualCostPct')) + '</span><strong class="neg">' + fmtPct(r.annualCostPct, 1, false) + '</strong></div>',
      kv(t('r.costPerTrip'), money(r.costPerTrip, cur) + ' <small>(' + fmtNum(r.bps, 1) + ' bps · ' + fmtNum(r.costPerTripPct, 2) + '%)</small>'),
      kv(t('r.annualCost'), money(r.annualCost, cur) + ' <small>(' + fmtNum(r.tradesPerYear, 0) + (ko() ? '회/년' : ' trips/yr') + ')</small>'),
      kv(t('r.breakeven'), '<span class="pos">' + fmtNum(r.breakevenGrossPct, 2) + '%</span>'),
      extra,
      '<div class="tbl-wrap" style="margin-top:14px"><table><thead><tr><th>' + esc(t('t2.tblFreq')) +
      '</th><th class="num">' + esc(t('t2.tblAnnual')) + '</th><th class="num">' + esc(t('t2.tblPct')) +
      '</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
      '<p class="calc-note">' + esc(t('tc.local')) + '</p>'
    ].join('');
  }

  function runPf() {
    var out = $('#pfOut');
    if (!out) return;
    var mode = (document.querySelector('input[name="pfMode"]:checked') || {}).value || 'stats';
    var r;
    if (mode === 'list') {
      r = profitFactorFromList(parseNumberList(val('#pfList')).values);
      if (!r) { out.innerHTML = err(t('t3.errList')); return; }
    } else {
      r = profitFactorFromStats({
        wins: val('#pfWins'), losses: val('#pfLosses'),
        avgWin: val('#pfAvgWin'), avgLoss: val('#pfAvgLoss')
      });
      if (!r) { out.innerHTML = err(t('t3.errStats')); return; }
    }
    var cur = curSel();
    var pfTxt = r.profitFactor === null ? '—' : (isFinite(r.profitFactor) ? fmtNum(r.profitFactor, 2) : '∞');
    var grid = '<div class="tbl-wrap" style="margin-top:14px"><table class="matrix"><thead><tr><th>' +
      esc(t('r.winRate')) + ' / ' + esc(t('t3.tblPayoff')) + '</th>' +
      PF_PAYOFFS.map(function (p) { return '<th class="num">' + p + ':1</th>'; }).join('') + '</tr></thead><tbody>' +
      pfGrid().map(function (row) {
        return '<tr><td>' + fmtPct(row.winRate, 0, false) + '</td>' + row.cells.map(function (c) {
          return '<td class="num' + (c.pf >= 1 ? ' pos' : ' neg') + '">' + fmtNum(c.pf, 2) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';

    out.innerHTML = [
      '<div class="calc-big"><span>' + esc(t('r.pf')) + '</span><strong class="' + (r.profitFactor >= 1 ? 'pos' : 'neg') + '">' + pfTxt + '</strong></div>',
      kv(t('t3.rTrades'), fmtNum(r.n, 0)),
      kv(t('r.winRate'), fmtPct(r.winRate, 1, false) + ' <small>' + fmtNum(r.wins, 0) + ' / ' + fmtNum(r.n, 0) + '</small>'),
      kv(t('r.payoff'), r.payoff === null ? '—' : fmtNum(r.payoff, 2)),
      kv(t('r.expectancy'), '<span class="' + (r.expectancy >= 0 ? 'pos' : 'neg') + '">' + money(r.expectancy, cur) + '</span>'),
      kv(t('r.expectancyR'), r.expectancyR === null ? '—' : fmtNum(r.expectancyR, 2) + ' R'),
      kv(t('r.breakevenWin'), r.breakevenWinRate === null ? '—' : fmtPct(r.breakevenWinRate, 1, false)),
      kv(t('r.requiredPayoff'), r.requiredPayoff === null ? '—' : fmtNum(r.requiredPayoff, 2)),
      grid,
      '<p class="calc-note">' + esc(t('tc.local')) + '</p>'
    ].join('');
  }

  function runOverfit() {
    var out = $('#ofOut');
    if (!out) return;
    var r = overfittingCheck({
      trades: val('#ofTrades'), params: val('#ofParams'), trials: val('#ofTrials'),
      isReturn: val('#ofIs'), oosReturn: val('#ofOos'), top5Share: val('#ofTop5'), months: val('#ofMonths')
    });
    if (!r) { out.innerHTML = err(t('t4.err')); return; }
    var bandCls = { low: 'pos', moderate: '', high: 'warn', veryHigh: 'neg' }[r.band];
    var rows = r.items.map(function (it) {
      var shown;
      if (it.kind === 'trades') shown = fmtNum(it.value, 0);
      else if (it.kind === 'ratio') shown = it.value === null ? (ko() ? '미입력' : 'not provided') : fmtNum(it.value, 1);
      else if (it.kind === 'pct') shown = it.value === null ? (ko() ? '미입력' : 'not provided') : fmtPct(it.value, 0, false);
      else if (it.kind === 'months') shown = it.value === null ? (ko() ? '미입력' : 'not provided') : fmtNum(it.value, 0) + (ko() ? '개월' : ' mo');
      else shown = it.value === null ? (ko() ? '미입력' : 'not provided') : fmtNum(it.value, 0);
      var pts = (it.assessed === false ? '≈ ' : '') + it.points + ' / ' + it.max;
      return '<tr><td>' + esc(t(it.key)) + '</td><td>' + esc(shown) + '</td><td class="num">' + pts + '</td></tr>';
    }).join('');
    var hasNeutral = r.items.some(function (i) { return i.assessed === false; });
    out.innerHTML = [
      '<div class="calc-big"><span>' + esc(t('r.riskScore')) + '</span><strong class="' + bandCls + '">' + r.score + ' / 100</strong></div>',
      '<div class="calc-band ' + r.band + '"><strong>' + esc(t('t4.band' + r.band.charAt(0).toUpperCase() + r.band.slice(1))) + '</strong>' +
      '<p>' + esc(t('t4.desc' + r.band.charAt(0).toUpperCase() + r.band.slice(1))) + '</p></div>',
      '<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th>' + esc(t('t4.tblItem')) +
      '</th><th>' + esc(t('t4.tblSeen')) + '</th><th class="num">' + esc(t('t4.tblPts')) +
      '</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
      (hasNeutral ? '<p class="calc-note">' + esc(t('t4.neutral')) + '</p>' : ''),
      '<p class="calc-note">' + esc(t('tc.local')) + '</p>'
    ].join('');
  }

  /* CSV analyzer */
  var csvText = null, csvName = '';
  function runCsvPreview() {
    var out = $('#csvOut');
    if (!out) return;
    if (!csvText) return;
    var r;
    try {
      r = global.QSA.analyze({ text: csvText, capital: '', format: 'auto', commissionBps: 1.5, taxBps: 0, slippageBps: 5 });
    } catch (e) {
      out.innerHTML = err(t('t5.err') + ' — ' + (e && e.message ? e.message : 'error'));
      return;
    }
    if (!r.ok) {
      var key = 'res.err.' + r.errors[0];
      out.innerHTML = err(t('t5.err') + ' — ' + t(key));
      return;
    }
    var fmtName = r.format === 'fills' ? t('t5.fmtFills') : r.format === 'closed' ? t('t5.fmtClosed') : t('t5.fmtEquity');
    var cur = curSel();
    var kpis = [
      [t('t5.rRows'), fmtNum(r.rowCount, 0), ''],
      [t('t5.rFormat'), esc(fmtName), 'small'],
      [t('t5.rTotal'), fmtPct(r.core.totalReturn), r.core.totalReturn >= 0 ? 'pos' : 'neg'],
      [t('t5.rMdd'), fmtPct(r.core.mdd, 2, false), 'neg']
    ];
    if (r.stats) {
      kpis.push([t('t5.rWin'), fmtPct(r.stats.winRate, 1, false), '']);
      kpis.push([t('t5.rPf'), isFinite(r.stats.profitFactor) ? fmtNum(r.stats.profitFactor, 2) : '∞', '']);
      kpis.push([t('t5.rCosts'), r.costTotal ? money(r.costTotal, cur) : '—', '']);
      kpis.push([t('t5.rTrades'), fmtNum(r.stats.n, 0), '']);
    }
    var cards = kpis.map(function (k) {
      return '<div class="kpi"><div class="klabel">' + esc(k[0]) + '</div><div class="kval ' + k[2] + '">' + k[1] + '</div></div>';
    }).join('');
    out.innerHTML = '<div class="kpis kpis-4">' + cards + '</div>' +
      '<p class="calc-note">' + esc(t('tc.local')) + '</p>' +
      '<div class="calc-actions"><button type="button" class="btn btn-primary" id="csvContinue">' + esc(t('t5.continue')) + '</button></div>' +
      '<p class="calc-note">' + esc(t('t5.continueHint')) + '</p>';
    var btn = $('#csvContinue');
    if (btn) btn.onclick = function () {
      try {
        sessionStorage.setItem('qsa.pendingText', csvText);
        sessionStorage.setItem('qsa.pendingName', csvName || 'pasted.csv');
      } catch (e) {}
      window.location.href = '/#analyze';
    };
  }

  function loadCsvText(text, name) {
    csvText = text; csvName = name || '';
    runCsvPreview();
  }

  function readCsvFile(file) {
    if (!file) return;
    var out = $('#csvOut');
    if (file.size > 5 * 1024 * 1024) {
      if (out) out.innerHTML = err(t('res.err.file_too_big'));
      return;
    }
    var fr = new FileReader();
    fr.onload = function () { loadCsvText(String(fr.result), file.name); };
    fr.onerror = function () { if (out) out.innerHTML = err(t('res.err.read_error')); };
    fr.readAsText(file, 'utf-8');
  }

  function loadSample(key) {
    var map = {
      executions: '/samples/sample_executions.csv',
      closed: '/samples/sample_closed_trades.csv',
      equity: '/samples/sample_equity_curve.csv'
    };
    var file = map[key];
    if (!file) return;
    fetch(file, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); })
      .then(function (txt) { loadCsvText(txt, file.split('/').pop()); })
      .catch(function (e) {
        var out = $('#csvOut');
        if (out) out.innerHTML = err(t('t5.err') + ' — ' + (e && e.message ? e.message : 'network'));
      });
  }

  /* ---------------- wiring ---------------- */
  var EXAMPLES = {
    mdd: '2026-01-02,10000000\n2026-02-02,10400000\n2026-03-02,10100000\n2026-04-02,11200000\n2026-05-04,9600000\n' +
      '2026-06-02,9300000\n2026-07-02,9900000\n2026-08-03,10800000\n2026-09-02,11300000\n2026-10-02,11600000'
  };

  function toolName() { return document.body.getAttribute('data-tool'); }

  function runTool() {
    var name = toolName();
    if (name === 'mdd') runMdd();
    else if (name === 'cost') runCost();
    else if (name === 'pf') runPf();
    else if (name === 'overfit') runOverfit();
  }

  function init() {
    I.initLang();
    applyLang();

    var langBtns = document.querySelectorAll('.lang button');
    for (var i = 0; i < langBtns.length; i++) {
      langBtns[i].addEventListener('click', function () {
        I.setLang(this.getAttribute('data-lang'));
        applyLang();
        runTool();
        if (toolName() === 'csv') runCsvPreview();
      });
    }

    var inputs = document.querySelectorAll('[data-run]');
    var timer = null;
    for (var j = 0; j < inputs.length; j++) {
      inputs[j].addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(runTool, 220);
      });
      inputs[j].addEventListener('change', function () { runTool(); });
    }
    var runBtns = document.querySelectorAll('[data-run-btn]');
    for (var r = 0; r < runBtns.length; r++) {
      runBtns[r].addEventListener('click', function (e) { e.preventDefault(); runTool(); });
    }
    var exBtns = document.querySelectorAll('[data-example]');
    for (var x = 0; x < exBtns.length; x++) {
      exBtns[x].addEventListener('click', function () {
        var name = toolName();
        if (name === 'mdd' && EXAMPLES.mdd) {
          var ta = $('#mddSeries');
          if (ta) ta.value = EXAMPLES.mdd;
          var radio = document.querySelector('input[name="mddMode"][value="series"]');
          if (radio) radio.checked = true;
          runMdd();
        }
      });
    }
    function markSeg() {
      var ins = document.querySelectorAll('.seg input');
      for (var q = 0; q < ins.length; q++) {
        if (ins[q].parentNode) ins[q].parentNode.classList.toggle('on', ins[q].checked);
      }
    }
    markSeg();
    var curSelEl = document.querySelector('#costCurrency');
    if (curSelEl) {
      curSelEl.addEventListener('change', function () {
        runTool();
        if (toolName() === 'csv' && csvText) runCsvPreview();
      });
    }

    var modes = document.querySelectorAll('input[name="mddMode"], input[name="pfMode"]');
    for (var m = 0; m < modes.length; m++) {
      modes[m].addEventListener('change', function () {
        var v = this.value;
        if (this.name === 'mddMode') {
          $('#mddSeriesBox').hidden = v !== 'series';
          $('#mddPeakBox').hidden = v !== 'peak';
        } else {
          $('#pfStatsBox').hidden = v !== 'stats';
          $('#pfListBox').hidden = v !== 'list';
        }
        markSeg();
        runTool();
      });
    }

    if (toolName() === 'csv') {
      var dz = $('#csvDrop'), fi = $('#csvFile');
      if (dz && fi) {
        dz.addEventListener('click', function (e) { if (!e.target.closest('button')) fi.click(); });
        dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
        ['dragenter', 'dragover'].forEach(function (ev) {
          dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
        });
        ['dragleave', 'drop'].forEach(function (ev) {
          dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
        });
        dz.addEventListener('drop', function (e) {
          var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) readCsvFile(f);
        });
        fi.addEventListener('change', function () {
          if (fi.files && fi.files[0]) readCsvFile(fi.files[0]);
          fi.value = '';
        });
        var browse = $('#csvBrowse');
        if (browse) browse.addEventListener('click', function (e) { e.stopPropagation(); fi.click(); });
      }
      var paste = $('#csvPaste');
      if (paste) {
        var pTimer = null;
        paste.addEventListener('input', function () {
          clearTimeout(pTimer);
          var v = paste.value;
          pTimer = setTimeout(function () { if (v.trim()) loadCsvText(v, 'pasted.csv'); else { csvText = null; runCsvPreview(); } }, 300);
        });
      }
      var sBtns = document.querySelectorAll('[data-sample]');
      for (var s = 0; s < sBtns.length; s++) {
        sBtns[s].addEventListener('click', function (e) {
          e.preventDefault();
          loadSample(this.getAttribute('data-sample'));
        });
      }
      var qs = new URLSearchParams(window.location.search);
      var demo = qs.get('sample');
      if (demo) setTimeout(function () { loadSample(demo); }, 100);
    }

    runTool();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.QSTools = {
    toNum: toNum, parseSeries: parseSeries, parseNumberList: parseNumberList,
    maxDrawdown: maxDrawdown, peakTrough: peakTrough, recoveryTable: recoveryTable,
    tradingCost: tradingCost, profitFactorFromStats: profitFactorFromStats,
    profitFactorFromList: profitFactorFromList, pfGrid: pfGrid, overfittingCheck: overfittingCheck
  };
})(typeof window !== 'undefined' ? window : globalThis);
