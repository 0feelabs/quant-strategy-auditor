/* QUANT STRATEGY AUDITOR — analysis engine.
 * Runs entirely in the browser (and in Node for tests). No network calls.
 * Input: CSV text + optional starting capital + cost assumptions.
 * Output: performance / risk / trade / cost-stress / heuristic diagnostics.
 *
 * This is a statistics tool. It does not give investment advice and never
 * tells anyone what to buy or sell.
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * CSV parsing
   * ------------------------------------------------------------------ */
  function detectDelimiter(line) {
    var cands = [',', ';', '\t'];
    var best = ',', bestN = -1;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], n = 0, q = false;
      for (var j = 0; j < line.length; j++) {
        var ch = line[j];
        if (ch === '"') q = !q;
        else if (ch === c && !q) n++;
      }
      if (n > bestN) { bestN = n; best = c; }
    }
    return best;
  }

  function splitLine(line, delim) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else q = false;
        } else cur += ch;
      } else if (ch === '"') {
        q = true;
      } else if (ch === delim) {
        out.push(cur); cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function parseCSV(text) {
    if (!text) throw new Error('empty');
    text = String(text).replace(/^\uFEFF/, '');
    var lines = text.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ''; });
    if (lines.length < 2) throw new Error('no_rows');
    var delim = detectDelimiter(lines[0]);
    var headers = splitLine(lines[0], delim).map(function (h) { return h.trim(); });
    var rows = [], objects = [];
    for (var i = 1; i < lines.length; i++) {
      var cells = splitLine(lines[i], delim);
      if (cells.length === 1 && cells[0].trim() === '') continue;
      rows.push(cells);
      var o = {};
      for (var j = 0; j < headers.length; j++) o[headers[j]] = cells[j] === undefined ? '' : cells[j].trim();
      objects.push(o);
    }
    return { headers: headers, rows: rows, objects: objects, delimiter: delim };
  }

  /* ------------------------------------------------------------------ *
   * Header detection
   * ------------------------------------------------------------------ */
  function norm(h) {
    return String(h || '')
      .replace(/^\uFEFF/, '')
      .toLowerCase()
      .replace(/\(.*?\)/g, ' ')
      .replace(/[_\-\/.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var ALIASES = {
    date: ['date', 'datetime', 'time', 'timestamp', 'exit date', 'exit time', 'closed at', 'sell date', 'exit', '청산일', '종료일', '날짜', '일시', '체결일', '거래일', '매도일'],
    entryDate: ['entry date', 'entry time', 'entry', 'open date', 'buy date', 'opened at', '진입일', '매수일', '진입 시간'],
    symbol: ['symbol', 'ticker', 'pair', 'market', 'instrument', 'asset', '종목', '종목명', '코인', '거래쌍', '심볼'],
    side: ['side', 'type', 'action', 'direction', 'order side', '구분', '매매', '매수매도', '포지션', '거래구분'],
    qty: ['qty', 'quantity', 'shares', 'size', 'units', 'amount', 'contracts', '수량', '체결수량', '주수'],
    price: ['price', 'px', 'fill price', 'exec price', 'execution price', 'trade price', 'avg price', '가격', '체결가', '단가', '평균단가'],
    entryPrice: ['entry price', 'entry px', 'buy price', 'open price', 'avg entry', '진입가', '매수가', '매수단가', '평균매수가'],
    exitPrice: ['exit price', 'exit px', 'sell price', 'close price', 'avg exit', '청산가', '매도가', '매도단가'],
    fee: ['fee', 'fees', 'commission', 'commissions', 'brokerage', '수수료', '수수료합'],
    tax: ['tax', 'taxes', 'transaction tax', 'securities tax', '세금', '거래세', '증권거래세'],
    slippage: ['slippage', 'slip', 'slippage cost', '슬리피지', '슬립'],
    pnl: ['pnl', 'p/l', 'profit', 'profit loss', 'net pnl', 'realized pnl', 'realized', 'gross pnl', 'gain', '손익', '실현손익', '손익금액', '수익금', '이익금'],
    ret: ['ret', 'return', 'returns', 'pct', 'return pct', 'pnl pct', 'roi', 'return pct', '수익률', '손익률', '수익률 pct'],
    equity: ['equity', 'balance', 'nav', 'portfolio value', 'account value', 'capital', 'equity curve', '자산', '잔고', '평가금액', '자산가치', '총자산'],
    notional: ['notional', 'position value', 'trade value', 'value traded', 'exposure', '거래금액', '체결금액', '포지션금액']
  };

  var normAliases = {};
  Object.keys(ALIASES).forEach(function (k) {
    normAliases[k] = ALIASES[k].map(norm);
  });

  function findColumn(headers, field) {
    var list = normAliases[field] || [];
    var nh = headers.map(norm);
    var i;
    for (i = 0; i < nh.length; i++) if (list.indexOf(nh[i]) !== -1) return headers[i];
    // contains-match, longest alias first to avoid 'value' beating 'portfolio value'
    var sorted = list.slice().sort(function (a, b) { return b.length - a.length; });
    for (var s = 0; s < sorted.length; s++) {
      var a = sorted[s];
      if (a.length < 4) continue;
      for (i = 0; i < nh.length; i++) {
        if (nh[i].indexOf(a) !== -1) return headers[i];
      }
    }
    return null;
  }

  function detectColumns(headers) {
    var c = {};
    ['date', 'entryDate', 'symbol', 'side', 'qty', 'price', 'entryPrice', 'exitPrice',
      'fee', 'tax', 'slippage', 'pnl', 'ret', 'equity', 'notional'].forEach(function (f) {
      c[f] = findColumn(headers, f);
    });
    return c;
  }

  function detectFormat(cols, rows) {
    var has = function (k) { return !!cols[k]; };
    var sideVals = 0, total = 0;
    if (cols.side) {
      for (var i = 0; i < Math.min(rows.length, 50); i++) {
        var v = norm(rows[i][cols.side]);
        if (v) { total++; if (/^(buy|b|sell|s|long|short|매수|매도)$/.test(v)) sideVals++; }
      }
    }
    var sideAlt = total > 0 && sideVals / total > 0.7;
    if (has('side') && sideAlt && has('qty') && has('price')) return 'fills';
    if (has('entryPrice') && has('exitPrice') && has('qty')) return 'closed';
    if (has('pnl')) {
      if (has('entryPrice') && has('exitPrice') && has('qty')) return 'closed';
      return 'closed';
    }
    if (has('equity') && !has('pnl') && !has('side')) return 'equity';
    if (has('side') && has('qty') && has('price')) return 'fills';
    if (has('ret') && has('date')) return 'closed';
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Value parsing
   * ------------------------------------------------------------------ */
  function toNum(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim();
    if (!s || s === '-' || s === '—') return NaN;
    var neg = /^\(.*\)$/.test(s);
    s = s.replace(/[()]/g, '')
      .replace(/[,\s]/g, '')
      .replace(/[₩$€£¥₿]/g, '')
      .replace(/%$/, '')
      .replace(/^\+/, '');
    if (s === '' || s === '-') return NaN;
    var n = parseFloat(s);
    if (isNaN(n)) return NaN;
    return neg ? -n : n;
  }

  function toBps(v, fallback) {
    var n = toNum(v);
    return isNaN(n) ? fallback : n;
  }

  var DATE_RE_ISO = /^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/;
  var DATE_RE_US = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/;

  function parseDate(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).trim();
    if (!s) return null;
    var m = s.match(DATE_RE_ISO);
    if (m) {
      return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    }
    m = s.match(DATE_RE_US);
    if (m) {
      var a = +m[1], b = +m[2];
      // US M/D/Y when one part > 12; else assume D/M/Y is rare in trading exports
      var mo = a, day = b;
      if (a > 12 && b <= 12) { mo = b; day = a; }
      return Date.UTC(+m[3], mo - 1, day, +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    }
    var t = Date.parse(s);
    return isNaN(t) ? null : t;
  }

  function isBuy(v) {
    var s = norm(v);
    return /^(buy|b|long|매수|매수체결|bid)$/.test(s);
  }
  function isSell(v) {
    var s = norm(v);
    return /^(sell|s|short|매도|매도체결|ask)$/.test(s);
  }

  function fmtDate(ms) {
    if (ms === null || ms === undefined) return '—';
    var d = new Date(ms);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }

  /* ------------------------------------------------------------------ *
   * Round-trip construction from executions (FIFO, long & short)
   * ------------------------------------------------------------------ */
  function buildRoundTrips(rows, cols, assumptions) {
    var fills = [];
    var skipped = 0;
    rows.forEach(function (r) {
      var t = parseDate(r[cols.date]);
      var px = toNum(r[cols.price]);
      var q = toNum(r[cols.qty]);
      if (t === null || !isFinite(px) || !isFinite(q) || q <= 0) { skipped++; return; }
      if (!isBuy(r[cols.side]) && !isSell(r[cols.side])) { skipped++; return; }
      var n = Math.abs(px * q);
      fills.push({
        t: t,
        sym: cols.symbol ? String(r[cols.symbol] || '—') : '—',
        sign: isBuy(r[cols.side]) ? 1 : -1,
        q: q, px: px, notional: n,
        fee: cols.fee ? Math.max(0, toNum(r[cols.fee]) || 0) : 0,
        tax: cols.tax ? Math.max(0, toNum(r[cols.tax]) || 0) : 0,
        slip: cols.slippage ? Math.max(0, toNum(r[cols.slippage]) || 0) : 0,
        hasCost: !!(cols.fee || cols.tax || cols.slippage)
      });
    });
    fills.sort(function (a, b) { return a.t - b.t; });

    var recordedCosts = fills.some(function (f) { return f.hasCost; });
    var lots = {};          // sym -> [{q, px, costPerUnit, t}]
    var trades = [];
    var openQty = 0;

    fills.forEach(function (f) {
      var sideSign = f.sign;
      var left = f.q;
      var list = lots[f.sym] || (lots[f.sym] = []);
      // Opening cost per unit for THIS fill (used only for modelled costs)
      var unitOpenCost = recordedCosts ? 0 : (assumptions.commissionBps + assumptions.slippageBps) / 10000;
      var unitCloseCost = recordedCosts ? 0 : (assumptions.commissionBps + assumptions.slippageBps +
        (sideSign < 0 ? assumptions.taxBps : 0)) / 10000;

      while (left > 1e-12 && list.length && list[0].sign !== sideSign) {
        var lot = list[0];
        var take = Math.min(left, lot.q);
        var entry = lot.px, exit = f.px;
        var gross = (exit - entry) * take * lot.sign;
        var cost;
        if (recordedCosts) {
          var openPart = lot.cost * (take / lot.q);
          var closePart = (f.fee + f.tax + f.slip) * (take / f.q);
          cost = openPart + closePart;
        } else {
          var openNotional = entry * take;
          var closeNotional = exit * take;
          cost = openNotional * (assumptions.commissionBps + assumptions.slippageBps) / 10000 +
            closeNotional * (assumptions.commissionBps + assumptions.slippageBps +
              (lot.sign > 0 ? assumptions.taxBps : 0)) / 10000;
        }
        trades.push({
          sym: f.sym,
          entryT: lot.t, exitT: f.t,
          entryPx: entry, exitPx: exit,
          qty: take, dir: lot.sign,
          gross: gross,
          cost: cost,
          net: gross - cost,
          notional: entry * take
        });
        lot.q -= take;
        if (lot.q <= 1e-12) list.shift();
        left -= take;
      }
      if (left > 1e-12) {
        var perUnitCost = recordedCosts ? (f.fee + f.tax + f.slip) / f.q : f.px * unitOpenCost;
        list.push({ sign: sideSign, q: left, px: f.px, t: f.t, cost: perUnitCost * left });
      }
      openQty = 0;
      Object.keys(lots).forEach(function (k) {
        lots[k].forEach(function (l) { openQty += l.q; });
      });
    });

    // Mark remaining open lots to the last seen price (excluded from trade stats)
    var lastPx = {};
    fills.forEach(function (f) { lastPx[f.sym] = f.px; });
    var openMtm = 0;
    Object.keys(lots).forEach(function (k) {
      lots[k].forEach(function (l) {
        openMtm += (lastPx[k] - l.px) * l.q * l.sign;
      });
    });

    trades.sort(function (a, b) { return a.exitT - b.exitT; });
    return {
      trades: trades,
      skipped: skipped,
      recordedCosts: recordedCosts,
      openQty: openQty,
      openMtm: openMtm,
      firstT: fills.length ? fills[0].t : null,
      lastT: fills.length ? fills[fills.length - 1].t : null
    };
  }

  function buildClosedTrades(rows, cols, assumptions, pnlIsGross) {
    var trades = [];
    var skipped = 0;
    var recordedCosts = !!(cols.fee || cols.tax || cols.slippage);
    rows.forEach(function (r) {
      var exitT = parseDate(r[cols.date]) ;
      if (exitT === null && cols.entryDate) exitT = parseDate(r[cols.entryDate]);
      if (exitT === null) { skipped++; return; }
      var entryT = cols.entryDate ? parseDate(r[cols.entryDate]) : null;
      var qty = cols.qty ? toNum(r[cols.qty]) : NaN;
      var ePx = cols.entryPrice ? toNum(r[cols.entryPrice]) : NaN;
      var xPx = cols.exitPrice ? toNum(r[cols.exitPrice]) : NaN;
      var pnl = cols.pnl ? toNum(r[cols.pnl]) : NaN;
      var recCost = 0;
      if (cols.fee) recCost += toNum(r[cols.fee]) || 0;
      if (cols.tax) recCost += toNum(r[cols.tax]) || 0;
      if (cols.slippage) recCost += toNum(r[cols.slippage]) || 0;
      var notional = cols.notional ? toNum(r[cols.notional]) : NaN;

      var gross, cost, net, dir = 1;
      if (isFinite(ePx) && isFinite(xPx) && isFinite(qty) && qty !== 0) {
        if (cols.side && isSell(r[cols.side])) dir = -1;
        gross = (xPx - ePx) * Math.abs(qty) * dir;
        if (isFinite(notional) && notional > 0) {
          cost = recordedCosts ? recCost : notional * ((assumptions.commissionBps * 2 + assumptions.taxBps + assumptions.slippageBps * 2) / 10000);
        } else {
          cost = recordedCosts ? recCost
            : ePx * Math.abs(qty) * (assumptions.commissionBps + assumptions.slippageBps) / 10000 +
              xPx * Math.abs(qty) * (assumptions.commissionBps + assumptions.slippageBps +
                (dir > 0 ? assumptions.taxBps : 0)) / 10000;
        }
        if (isFinite(pnl)) {           // trust the PnL column; derive gross from it
          if (pnlIsGross) { gross = pnl; net = gross - cost; }
          else { net = pnl; gross = net + cost; }
        } else {
          net = gross - cost;
        }
      } else if (isFinite(pnl)) {
        // PnL-only rows: costs are modelled only if a position value is known.
        var posVal = isFinite(notional) && notional > 0 ? notional : NaN;
        if (!isFinite(posVal) && cols.ret) {
          var rr = toNum(r[cols.ret]);
          if (isFinite(rr) && rr !== 0) posVal = Math.abs(pnl / (rr / 100));
        }
        if (!recordedCosts && isFinite(posVal) && posVal > 0) {
          cost = posVal * ((assumptions.commissionBps * 2 + assumptions.taxBps + assumptions.slippageBps * 2) / 10000);
        } else {
          cost = recordedCosts ? recCost : 0;
        }
        net = pnlIsGross ? pnl - cost : pnl;
        gross = pnlIsGross ? pnl : net + cost;
      } else {
        if (cols.ret) {
          var rp = toNum(r[cols.ret]);
          if (!isFinite(rp)) { skipped++; return; }
          if (!isFinite(notional) || notional <= 0) { skipped++; return; }
          gross = notional * rp / 100;
          cost = recordedCosts ? recCost : 0;
          net = gross - cost;
        } else { skipped++; return; }
      }
      trades.push({
        sym: cols.symbol ? String(r[cols.symbol] || '—') : '—',
        entryT: entryT, exitT: exitT, entryPx: ePx, exitPx: xPx,
        qty: qty, dir: dir, gross: gross, cost: cost, net: net,
        notional: isFinite(notional) ? notional : (isFinite(ePx) && isFinite(qty) ? Math.abs(ePx * qty) : NaN)
      });
    });
    trades.sort(function (a, b) { return a.exitT - b.exitT; });
    return {
      trades: trades, skipped: skipped, recordedCosts: recordedCosts,
      openQty: 0, openMtm: 0,
      firstT: trades.length ? (trades[0].entryT || trades[0].exitT) : null,
      lastT: trades.length ? trades[trades.length - 1].exitT : null
    };
  }

  function buildEquitySeries(rows, cols) {
    var pts = [], skipped = 0;
    rows.forEach(function (r) {
      var t = parseDate(r[cols.date]);
      var v = toNum(r[cols.equity]);
      if (t === null || !isFinite(v)) { skipped++; return; }
      pts.push({ t: t, v: v });
    });
    pts.sort(function (a, b) { return a.t - b.t; });
    return { points: pts, skipped: skipped };
  }

  /* ------------------------------------------------------------------ *
   * Metrics
   * ------------------------------------------------------------------ */
  function stddev(a) {
    if (a.length < 2) return 0;
    var m = a.reduce(function (s, x) { return s + x; }, 0) / a.length;
    var v = a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1);
    return Math.sqrt(v);
  }

  function maxDrawdown(points) {
    if (!points.length) return { dd: 0, peakT: null, troughT: null, peakV: null };
    var peak = points[0].v, best = 0, peakT = points[0].t, troughT = points[0].t, curPeakT = points[0].t;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p.v > peak) { peak = p.v; curPeakT = p.t; }
      var dd = peak > 0 ? p.v / peak - 1 : 0;
      if (dd < best) { best = dd; peakT = curPeakT; troughT = p.t; }
    }
    return { dd: best, peakT: peakT, troughT: troughT };
  }

  function recovery(points, peakT, troughT) {
    if (peakT === null) return { days: null, recovered: false };
    var peakV = null, troughIdx = -1, i;
    for (i = 0; i < points.length; i++) if (points[i].t === peakT) peakV = points[i].v;
    for (i = 0; i < points.length; i++) if (points[i].t === troughT) troughIdx = i;
    if (peakV === null || troughIdx < 0) return { days: null, recovered: false };
    for (i = troughIdx; i < points.length; i++) {
      if (points[i].v >= peakV) return { days: (points[i].t - troughT) / 86400000, recovered: true, at: points[i].t };
    }
    return { days: (points[points.length - 1].t - troughT) / 86400000, recovered: false };
  }

  function longestUnderwater(points) {
    if (!points.length) return 0;
    var peak = points[0].v, startT = points[0].t, best = 0;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p.v >= peak) { peak = p.v; startT = p.t; }
      else best = Math.max(best, (p.t - startT) / 86400000);
    }
    return best;
  }

  function groupByPeriod(points, initial, kind) {
    var out = [], lastByKey = {}, prev = initial;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var d = new Date(p.t);
      var key = kind === 'year'
        ? String(d.getUTCFullYear())
        : d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
      lastByKey[key] = p.v;
    }
    var keys = Object.keys(lastByKey).sort();
    keys.forEach(function (k) {
      var v = lastByKey[k];
      out.push({ key: k, ret: prev > 0 ? v / prev - 1 : 0, end: v });
      prev = v;
    });
    return out;
  }

  function computeCore(points, initial, spanDays) {
    var finalV = points.length ? points[points.length - 1].v : initial;
    var total = initial > 0 ? finalV / initial - 1 : 0;
    var years = spanDays / 365.25;
    var cagr = (years > 0 && initial > 0 && finalV > 0) ? Math.pow(finalV / initial, 1 / years) - 1 : null;
    var mdd = maxDrawdown(points);
    var rec = recovery(points, mdd.peakT, mdd.troughT);
    var months = groupByPeriod(points, initial, 'month');
    var mrets = months.map(function (m) { return m.ret; });
    var vol = stddev(mrets) * Math.sqrt(12);
    var sharpe = vol > 0 && cagr !== null ? cagr / vol : null;
    var calmar = mdd.dd < 0 && cagr !== null ? cagr / Math.abs(mdd.dd) : null;
    return {
      initial: initial,
      final: finalV,
      netProfit: finalV - initial,
      totalReturn: total,
      cagr: cagr,
      years: years,
      mdd: mdd.dd,
      mddPeak: mdd.peakT,
      mddTrough: mdd.troughT,
      recoveryDays: rec.days,
      recovered: rec.recovered,
      recoveryAt: rec.at || null,
      longestUnderwaterDays: longestUnderwater(points),
      currentDd: (function () {
        var peak = points.length ? points[0].v : initial;
        for (var i = 0; i < points.length; i++) peak = Math.max(peak, points[i].v);
        return peak > 0 ? (points.length ? points[points.length - 1].v : initial) / peak - 1 : 0;
      })(),
      volAnnual: vol,
      sharpe: sharpe,
      calmar: calmar,
      months: months
    };
  }

  function tradeStats(trades) {
    var nets = trades.map(function (t) { return t.net; });
    var n = nets.length;
    var wins = nets.filter(function (x) { return x > 0; });
    var losses = nets.filter(function (x) { return x < 0; });
    var grossWin = wins.reduce(function (s, x) { return s + x; }, 0);
    var grossLoss = losses.reduce(function (s, x) { return s + x; }, 0);
    var avgWin = wins.length ? grossWin / wins.length : 0;
    var avgLoss = losses.length ? grossLoss / losses.length : 0;
    var maxConsec = 0, cur = 0;
    nets.forEach(function (x) { if (x < 0) { cur++; maxConsec = Math.max(maxConsec, cur); } else cur = 0; });
    var sum = function (a) { return a.reduce(function (s, x) { return s + x; }, 0); };
    var holds = trades.filter(function (t) { return t.entryT && t.exitT; })
      .map(function (t) { return (t.exitT - t.entryT) / 86400000; });
    return {
      n: n,
      wins: wins.length,
      losses: losses.length,
      winRate: n ? wins.length / n : null,
      avgWin: avgWin,
      avgLoss: avgLoss,
      payoff: avgLoss !== 0 ? avgWin / Math.abs(avgLoss) : null,
      profitFactor: grossLoss !== 0 ? grossWin / Math.abs(grossLoss) : (grossWin > 0 ? Infinity : null),
      expectancy: n ? sum(nets) / n : null,
      maxConsecLosses: maxConsec,
      best: n ? Math.max.apply(null, nets) : null,
      worst: n ? Math.min.apply(null, nets) : null,
      avgHoldDays: holds.length ? holds.reduce(function (s, x) { return s + x; }, 0) / holds.length : null
    };
  }

  function topConcentration(trades) {
    var profits = trades.map(function (t) { return t.net; }).filter(function (x) { return x > 0; })
      .sort(function (a, b) { return b - a; });
    var totalWin = profits.reduce(function (s, x) { return s + x; }, 0);
    if (!profits.length || totalWin <= 0) return null;
    var top = profits.slice(0, 5).reduce(function (s, x) { return s + x; }, 0);
    return top / totalWin;
  }

  function buildEquityFromTrades(trades, initial, firstT) {
    var pts = [];
    if (firstT !== null) pts.push({ t: firstT, v: initial });
    var eq = initial;
    trades.forEach(function (t) {
      eq += t.net;
      pts.push({ t: t.exitT, v: eq });
    });
    if (!pts.length) pts.push({ t: Date.now(), v: initial });
    return pts;
  }

  /* ------------------------------------------------------------------ *
   * Heuristic robustness score (transparent, additive)
   * ------------------------------------------------------------------ */
  function robustness(ctx) {
    var parts = [];
    var n = ctx.tradeCount;
    var spanDays = ctx.spanDays;
    // 1) sample size
    var p1, n1 = 'sample';
    if (n !== null) {
      p1 = n >= 100 ? 20 : n >= 30 ? 15 : n >= 10 ? 8 : 3;
    } else {
      p1 = spanDays >= 365 * 3 ? 20 : spanDays >= 365 ? 15 : spanDays >= 90 ? 8 : 3;
    }
    parts.push({ key: 'sample', points: p1, max: 20 });

    // 2) cost resilience (profit factor at 2x costs)
    var s2 = ctx.stress ? ctx.stress.filter(function (s) { return s.mult === 2; })[0] : null;
    var p2, p3;
    if (s2 && s2.profitFactor !== null && isFinite(s2.profitFactor)) {
      p2 = s2.profitFactor >= 1.5 ? 25 : s2.profitFactor >= 1.2 ? 20 : s2.profitFactor >= 1.0 ? 12 : 0;
      var ret1 = ctx.core.totalReturn;
      var ret2 = s2.totalReturn;
      var retention = ret1 > 0 ? ret2 / ret1 : (ret2 >= ret1 ? 1 : 0);
      p3 = retention >= 0.8 ? 20 : retention >= 0.5 ? 14 : retention >= 0.2 ? 8 : retention > 0 ? 4 : 0;
    } else {
      p2 = 12; p3 = 10; // neutral half-credit: not assessable from this file
    }
    parts.push({ key: 'costPF', points: p2, max: 25, assessed: !!(s2 && s2.profitFactor !== null) });
    parts.push({ key: 'costRetention', points: p3, max: 20, assessed: !!(s2 && s2.profitFactor !== null) });

    // 4) drawdown
    var dd = Math.abs(ctx.core.mdd);
    var p4 = dd <= 0.10 ? 20 : dd <= 0.20 ? 15 : dd <= 0.30 ? 10 : dd <= 0.50 ? 5 : 0;
    parts.push({ key: 'drawdown', points: p4, max: 20 });

    // 5) profit concentration
    var p5;
    var c = ctx.top5Share;
    if (c === null || c === undefined) p5 = 7;
    else p5 = c <= 0.30 ? 15 : c <= 0.50 ? 10 : c <= 0.70 ? 5 : 0;
    parts.push({ key: 'concentration', points: p5, max: 15, assessed: c !== null && c !== undefined });

    var total = parts.reduce(function (s, x) { return s + x.points; }, 0);
    var grade = total >= 80 ? 'robust' : total >= 60 ? 'moderate' : total >= 40 ? 'fragile' : 'highRisk';
    return { total: total, parts: parts, grade: grade };
  }

  /* ------------------------------------------------------------------ *
   * Flags
   * ------------------------------------------------------------------ */
  function makeFlags(ctx) {
    var f = [];
    var s2 = ctx.stress ? ctx.stress.filter(function (s) { return s.mult === 2; })[0] : null;
    if (s2 && s2.profitFactor !== null && s2.profitFactor < 1) f.push({ key: 'edgeDiesAt2x', severity: 'high', v: s2.profitFactor });
    if (ctx.costShare !== null && ctx.costShare > 0.40) f.push({ key: 'costDrag', severity: 'high', v: ctx.costShare });
    if (ctx.tradeCount !== null && ctx.tradeCount > 0 && ctx.tradeCount < 30) f.push({ key: 'smallSample', severity: 'medium', v: ctx.tradeCount });
    if (ctx.spanDays < 90) f.push({ key: 'shortSpan', severity: 'medium', v: ctx.spanDays });
    if (ctx.top5Share !== null && ctx.top5Share > 0.5) f.push({ key: 'profitConcentrated', severity: 'medium', v: ctx.top5Share });
    if (ctx.stats && ctx.stats.maxConsecLosses >= 8) f.push({ key: 'losingStreak', severity: 'medium', v: ctx.stats.maxConsecLosses });
    if (Math.abs(ctx.core.mdd) > 0.25) f.push({ key: 'deepDrawdown', severity: 'high', v: Math.abs(ctx.core.mdd) });
    if (ctx.stats && ctx.stats.n > 0 && ctx.stats.n / Math.max(ctx.spanDays / 30.44, 0.2) > 60) f.push({ key: 'overtrading', severity: 'medium', v: ctx.stats.n / (ctx.spanDays / 30.44) });
    if (ctx.openQty > 0) f.push({ key: 'openPositions', severity: 'info', v: ctx.openQty });
    if (ctx.cagr !== null && ctx.spanDays < 90) f.push({ key: 'cagrCaveat', severity: 'info', v: ctx.spanDays });
    return f;
  }

  /* ------------------------------------------------------------------ *
   * Main analyze()
   * ------------------------------------------------------------------ */
  function analyze(opts) {
    var text = opts.text;
    var initial = toNum(opts.capital);
    if (!isFinite(initial) || initial <= 0) initial = 10000000;
    var assumptions = {
      commissionBps: toBps(opts.commissionBps, 1.5),
      taxBps: toBps(opts.taxBps, 0),
      slippageBps: toBps(opts.slippageBps, 5)
    };
    var parsed = parseCSV(text);
    var cols = detectColumns(parsed.headers);
    var format = opts.format && opts.format !== 'auto' ? opts.format : detectFormat(cols, parsed.objects);

    var out = {
      ok: false,
      format: format,
      columns: cols,
      headers: parsed.headers,
      rowCount: parsed.objects.length,
      skipped: 0,
      assumptions: assumptions,
      errors: [],
      warnings: [],
      stress: null,
      stats: null,
      core: null,
      trades: null,
      score: null,
      flags: []
    };

    if (!format) {
      out.errors.push('format_unknown');
      return out;
    }
    if (format === 'fills' && (!cols.date || !cols.price || !cols.qty || !cols.side)) {
      out.errors.push('missing_fill_columns');
      return out;
    }
    if (format === 'closed' && (!cols.date && !cols.entryDate)) {
      out.errors.push('missing_date');
      return out;
    }
    if (format === 'equity' && (!cols.date || !cols.equity)) {
      out.errors.push('missing_equity_columns');
      return out;
    }

    var points, spans, costTotal = 0, grossTotal = 0, costSource = 'none';

    if (format === 'equity') {
      var es = buildEquitySeries(parsed.objects, cols);
      out.skipped = es.skipped;
      if (es.points.length < 3) { out.errors.push('too_few_points'); return out; }
      points = es.points;
      if (!opts.capital) {
        // display in original units when no capital is supplied
        initial = es.points[0].v;
      } else {
        var scale = initial / es.points[0].v;
        points = points.map(function (p) { return { t: p.t, v: p.v * scale }; });
      }
      var span = (points[points.length - 1].t - points[0].t) / 86400000;
      out.core = computeCore(points, initial, span);
      out.spanDays = span;
      out.firstT = points[0].t;
      out.lastT = points[points.length - 1].t;
      out.equity = points;
      out.costSource = 'na';
    } else {
      var built = format === 'fills'
        ? buildRoundTrips(parsed.objects, cols, assumptions)
        : buildClosedTrades(parsed.objects, cols, assumptions, !!opts.pnlIsGross);

      out.skipped = built.skipped;
      out.openQty = built.openQty;
      out.openMtm = built.openMtm;
      out.costSource = built.recordedCosts ? 'recorded' : (built.trades.some(function (t) { return t.cost > 0; }) ? 'modelled' : 'none');
      if (!built.trades.length) { out.errors.push('no_trades'); return out; }

      var firstT = built.firstT || built.trades[0].entryT || built.trades[0].exitT;
      var lastT = built.lastT || built.trades[built.trades.length - 1].exitT;
      span = (lastT - firstT) / 86400000;
      points = buildEquityFromTrades(built.trades, initial, firstT);
      out.core = computeCore(points, initial, span);
      out.spanDays = span;
      out.firstT = firstT;
      out.lastT = lastT;
      out.stats = tradeStats(built.trades);
      out.trades = built.trades;
      out.equity = points;
      out.top5Share = topConcentration(built.trades);
      built.trades.forEach(function (t) { costTotal += t.cost; grossTotal += t.gross; });
      out.costTotal = costTotal;
      out.grossTotal = grossTotal;
      out.costShare = grossTotal > 0 ? costTotal / grossTotal : (costTotal > 0 ? null : 0);

      // cost stress: rebuild equity at 1.0x / 1.5x / 2.0x
      var mults = [1, 1.5, 2];
      var assessable = built.trades.some(function (t) { return t.cost > 0; }) ||
        (format === 'closed' && built.recordedCosts);
      if (assessable) {
        out.stress = mults.map(function (m) {
          var eq = initial;
          var p = [];
          if (firstT !== null) p.push({ t: firstT, v: initial });
          var trs = built.trades.map(function (t) {
            var net = t.gross - t.cost * m;
            eq += net;
            p.push({ t: t.exitT, v: eq });
            return { net: net, gross: t.gross };
          });
          var st = tradeStats(trs.map(function (t, i) {
            return { net: t.net, entryT: built.trades[i].entryT, exitT: built.trades[i].exitT };
          }));
          var c = computeCore(p, initial, span);
          return {
            mult: m,
            final: eq,
            totalReturn: c.totalReturn,
            cagr: c.cagr,
            mdd: c.mdd,
            profitFactor: st.profitFactor,
            costTotal: costTotal * m,
            series: p
          };
        });
      }
    }

    out.core = out.core;
    out.ok = true;
    out.monthly = out.core.months.map(function (m) {
      if (out.trades) {
        var key = m.key;
        var inMonth = out.trades.filter(function (t) {
          var d = new Date(t.exitT);
          return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) === key;
        });
        m.trades = inMonth.length;
        m.winRate = inMonth.length
          ? inMonth.filter(function (t) { return t.net > 0; }).length / inMonth.length : null;
      }
      return m;
    });
    out.yearly = groupByPeriod(out.equity, initial, 'year');

    out.tradeCount = out.stats ? out.stats.n : null;
    out.score = robustness({
      tradeCount: out.tradeCount, spanDays: out.spanDays, stress: out.stress,
      core: out.core, top5Share: out.top5Share
    });
    out.flags = makeFlags({
      stress: out.stress, costShare: out.costShare, tradeCount: out.tradeCount,
      spanDays: out.spanDays, top5Share: out.top5Share, stats: out.stats,
      core: out.core, openQty: out.openQty || 0, cagr: out.core.cagr
    });
    out.drawdown = (function () {
      var peak = out.equity[0].v, arr = [];
      out.equity.forEach(function (p) {
        peak = Math.max(peak, p.v);
        arr.push({ t: p.t, dd: peak > 0 ? p.v / peak - 1 : 0 });
      });
      return arr;
    })();
    return out;
  }

  /* ------------------------------------------------------------------ *
   * CSV export of the summary
   * ------------------------------------------------------------------ */
  function summaryCSV(r, t) {
    var rows = [];
    rows.push(['section', 'metric', 'value']);
    function add(s, k, v) { rows.push([s, k, v]); }
    add('performance', 'format', r.format);
    add('performance', 'period_start', fmtDate(r.firstT));
    add('performance', 'period_end', fmtDate(r.lastT));
    add('performance', 'days', r.spanDays.toFixed(1));
    add('performance', 'starting_capital', r.core.initial);
    add('performance', 'final_equity', r.core.final);
    add('performance', 'net_profit', r.core.netProfit);
    add('performance', 'total_return_pct', (r.core.totalReturn * 100).toFixed(4));
    if (r.core.cagr !== null) add('performance', 'cagr_pct', (r.core.cagr * 100).toFixed(4));
    add('risk', 'max_drawdown_pct', (r.core.mdd * 100).toFixed(4));
    add('risk', 'mdd_peak', fmtDate(r.core.mddPeak));
    add('risk', 'mdd_trough', fmtDate(r.core.mddTrough));
    add('risk', 'recovery_days', r.core.recoveryDays === null ? '' : r.core.recoveryDays.toFixed(1));
    add('risk', 'recovered', r.core.recovered);
    add('risk', 'longest_underwater_days', r.core.longestUnderwaterDays.toFixed(1));
    if (r.stats) {
      add('trades', 'count', r.stats.n);
      add('trades', 'win_rate_pct', (r.stats.winRate * 100).toFixed(2));
      add('trades', 'avg_win', r.stats.avgWin.toFixed(4));
      add('trades', 'avg_loss', r.stats.avgLoss.toFixed(4));
      add('trades', 'payoff_ratio', r.stats.payoff === null ? '' : r.stats.payoff.toFixed(4));
      add('trades', 'profit_factor', r.stats.profitFactor === null ? '' : r.stats.profitFactor.toFixed(4));
      add('trades', 'expectancy', r.stats.expectancy.toFixed(4));
      add('trades', 'max_consecutive_losses', r.stats.maxConsecLosses);
      add('costs', 'total_costs', r.costTotal.toFixed(2));
      add('costs', 'cost_share_of_gross_pct', r.costShare === null ? '' : (r.costShare * 100).toFixed(2));
      if (r.stress) r.stress.forEach(function (s) {
        add('stress_' + s.mult + 'x', 'total_return_pct', (s.totalReturn * 100).toFixed(4));
        add('stress_' + s.mult + 'x', 'mdd_pct', (s.mdd * 100).toFixed(4));
        add('stress_' + s.mult + 'x', 'profit_factor', s.profitFactor === null ? '' : s.profitFactor.toFixed(4));
      });
    }
    add('score', 'heuristic_robustness', r.score.total);
    add('score', 'grade', r.score.grade);
    return rows.map(function (row) {
      return row.map(function (c) {
        var s = String(c === null || c === undefined ? '' : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\n');
  }

  var api = {
    parseCSV: parseCSV,
    detectColumns: detectColumns,
    detectFormat: detectFormat,
    parseDate: parseDate,
    analyze: analyze,
    summaryCSV: summaryCSV,
    fmtDate: fmtDate,
    _internal: {
      toNum: toNum, buildRoundTrips: buildRoundTrips, buildClosedTrades: buildClosedTrades,
      tradeStats: tradeStats, maxDrawdown: maxDrawdown, buildEquityFromTrades: buildEquityFromTrades
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.QSA = api;
})(typeof window !== 'undefined' ? window : globalThis);
