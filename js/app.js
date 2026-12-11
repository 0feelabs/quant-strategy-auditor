/* QUANT STRATEGY AUDITOR — UI controller.
   Everything runs locally: FileReader + engine.js. No network calls except
   loading the bundled sample CSVs. */
(function () {
  'use strict';
  var I = window.QSAi18n;
  var t = I.t;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var SAMPLES = {
    executions: { file: 'samples/sample_executions.csv', key: 'res.sample.executions' },
    closed: { file: 'samples/sample_closed_trades.csv', key: 'res.sample.closed' },
    equity: { file: 'samples/sample_equity_curve.csv', key: 'res.sample.equity' }
  };

  var state = {
    text: null, name: '', size: 0, sampleKey: null,
    result: null, currency: 'KRW', detected: null
  };

  /* ---------------- language ---------------- */
  function localize() {
    var lang = I.lang;
    document.documentElement.lang = lang;
    document.title = t('meta.title');
    $$('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    $$('[data-i18n-html]').forEach(function (el) {
      el.innerHTML = t(el.getAttribute('data-i18n-html'));
    });
    $$('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    $$('.lang button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === lang));
    });
    if (state.detected) showDataset();
    if (state.result) {
      render(state.result, true);
      setStatus(t('res.status.done'), 'ok');
    } else if (state.detected) {
      setStatus(t('res.status.parsed', { n: state.detected.rows }));
    }
  }

  /* ---------------- formatting ---------------- */
  var SYM = { KRW: 'KRW ', USD: '$', EUR: '€', USDT: 'USDT ', JPY: '¥' };
  function fmtMoney(v, currency, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var cur = currency || state.currency;
    var d = digits === undefined ? (cur === 'KRW' || cur === 'JPY' ? 0 : 2) : digits;
    var s = Math.abs(v).toLocaleString(I.lang === 'ko' ? 'ko-KR' : 'en-US', {
      minimumFractionDigits: d, maximumFractionDigits: d
    });
    return (v < 0 ? '−' : '') + (SYM[cur] || '') + s;
  }
  function fmtCompact(v) {
    if (!isFinite(v)) return '—';
    var a = Math.abs(v);
    var sign = v < 0 ? '−' : '';
    if (a >= 1e9) return sign + (a / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return sign + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return sign + (a / 1e3).toFixed(1) + 'k';
    return sign + a.toFixed(0);
  }
  function fmtPct(v, digits, signed) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    var d = digits === undefined ? 2 : digits;
    var s = (Math.abs(v) * 100).toFixed(d);
    var sign = signed === false ? (v < 0 ? '−' : '') : (v > 0 ? '+' : v < 0 ? '−' : '');
    return sign + s + '%';
  }
  function fmtNum(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return v.toLocaleString(I.lang === 'ko' ? 'ko-KR' : 'en-US', {
      minimumFractionDigits: digits || 0, maximumFractionDigits: digits === undefined ? 2 : digits
    });
  }
  function fmtDate(ms) {
    if (ms === null || ms === undefined) return '—';
    return window.QSA.fmtDate(ms);
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function unitSep() { return I.lang === 'ko' ? '' : ' '; }
  function daysTxt(d) {
    if (d === null || d === undefined || !isFinite(d)) return '—';
    if (d < 1) {
      var h = d * 24;
      return fmtNum(h, h < 10 ? 1 : 0) + unitSep() + t('res.hourUnit');
    }
    return fmtNum(d, d < 10 ? 1 : 0) + unitSep() + t('res.daysUnit');
  }
  function spanTxt(d) {
    if (d < 1) return fmtNum(d * 24, 1) + unitSep() + t('res.hourUnit');
    return fmtNum(d, 0) + unitSep() + t('res.daysUnit');
  }

  /* ---------------- charts ---------------- */
  var NS = 'http://www.w3.org/2000/svg';
  var chartSeq = 0;
  function el(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function drawLine(host, series, opts) {
    host.innerHTML = '';
    var W = 760, H = opts.height || 260, padL = 54, padR = 12, padT = 12, padB = 26;
    var all = [];
    series.forEach(function (s) { all = all.concat(s.points); });
    if (!all.length) return;
    var minT = Infinity, maxT = -Infinity, minV = Infinity, maxV = -Infinity;
    all.forEach(function (p) {
      if (p.t < minT) minT = p.t;
      if (p.t > maxT) maxT = p.t;
      if (p.v < minV) minV = p.v;
      if (p.v > maxV) maxV = p.v;
    });
    if (opts.includeZero) minV = Math.min(minV, 0);
    var spanV = maxV - minV || Math.abs(maxV) || 1;
    minV -= spanV * 0.06; maxV += spanV * 0.08;
    if (minT === maxT) maxT = minT + 86400000;
    function X(tt) { return padL + (tt - minT) / (maxT - minT) * (W - padL - padR); }
    function Y(v) { return padT + (maxV - v) / (maxV - minV) * (H - padT - padB); }

    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', preserveAspectRatio: 'xMidYMid meet' });
    var defs = el('defs', {});
    svg.appendChild(defs);
    var seq = chartSeq++;
    // grid + y labels
    var ticks = 4;
    for (var i = 0; i <= ticks; i++) {
      var v = minV + (maxV - minV) * i / ticks;
      var y = Y(v);
      svg.appendChild(el('line', { x1: padL, y1: y, x2: W - padR, y2: y, stroke: '#EEE7D6', 'stroke-width': 1 }));
      var lb = el('text', { x: padL - 8, y: y + 4, 'text-anchor': 'end', fill: '#8A968F', 'font-size': 10, 'font-family': 'ui-monospace,monospace' });
      lb.textContent = (opts.fmtY || fmtCompact)(v);
      svg.appendChild(lb);
    }
    // zero line
    if (minV < 0 && maxV > 0) {
      svg.appendChild(el('line', { x1: padL, y1: Y(0), x2: W - padR, y2: Y(0), stroke: '#C9BFA6', 'stroke-width': 1 }));
    }
    // x labels
    var xTicks = 4;
    for (var j = 0; j <= xTicks; j++) {
      var tt = minT + (maxT - minT) * j / xTicks;
      var x = X(tt);
      var tx = el('text', {
        x: x, y: H - 8, 'text-anchor': j === 0 ? 'start' : j === xTicks ? 'end' : 'middle',
        fill: '#8A968F', 'font-size': 10, 'font-family': 'ui-monospace,monospace'
      });
      tx.textContent = (opts.fmtT || function (ms) { return fmtDate(ms).slice(0, 7); })(tt);
      svg.appendChild(tx);
    }
    // series
    series.forEach(function (s, idx) {
      var pts = s.points;
      if (pts.length > 900) {
        var step = Math.ceil(pts.length / 900), sampled = [];
        for (var k = 0; k < pts.length; k += step) sampled.push(pts[k]);
        if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);
        pts = sampled;
      }
      var d = '';
      pts.forEach(function (p, i2) { d += (i2 ? ' L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.v).toFixed(1); });
      if (s.fill) {
        var gid = 'g' + seq + '_' + idx;
        var grad = el('linearGradient', { id: gid, x1: '0', y1: '0', x2: '0', y2: '1' });
        grad.appendChild(el('stop', { offset: '0', 'stop-color': s.color, 'stop-opacity': '.20' }));
        grad.appendChild(el('stop', { offset: '1', 'stop-color': s.color, 'stop-opacity': '0' }));
        defs.appendChild(grad);
        svg.appendChild(el('path', {
          d: d + ' L' + X(pts[pts.length - 1].t).toFixed(1) + ' ' + Y(Math.max(minV, 0)).toFixed(1) +
            ' L' + X(pts[0].t).toFixed(1) + ' ' + Y(Math.max(minV, 0)).toFixed(1) + ' Z',
          fill: 'url(#' + gid + ')', stroke: 'none'
        }));
      }
      svg.appendChild(el('path', {
        d: d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2,
        'stroke-dasharray': s.dash || 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      }));
    });
    host.appendChild(svg);

    // tooltip
    if (opts.tooltip) {
      var tip = document.createElement('div');
      tip.className = 'tooltip';
      host.appendChild(tip);
      var primary = series[0].points;
      host.onmousemove = function (ev) {
        var rect = host.getBoundingClientRect();
        var rel = (ev.clientX - rect.left) / rect.width * W;
        if (rel < padL || rel > W - padR) { tip.style.opacity = 0; return; }
        var target = minT + (rel - padL) / (W - padL - padR) * (maxT - minT);
        var best = primary[0], bd = Infinity;
        primary.forEach(function (p) { var d2 = Math.abs(p.t - target); if (d2 < bd) { bd = d2; best = p; } });
        tip.textContent = fmtDate(best.t) + ' · ' + (opts.fmtY || fmtMoney)(best.v);
        tip.style.left = (X(best.t) / W * 100) + '%';
        tip.style.top = (Y(best.v) / H * 100) + '%';
        tip.style.opacity = 1;
      };
      host.onmouseleave = function () { tip.style.opacity = 0; };
    }
  }

  function drawBars(host, rows, opts) {
    host.innerHTML = '';
    if (!rows.length) return;
    var W = 760, H = opts.height || 190, padL = 46, padR = 10, padT = 12, padB = 34;
    var vals = rows.map(function (r) { return r.ret; });
    var maxA = Math.max.apply(null, vals.map(function (v) { return Math.abs(v); })) || 0.01;
    var minV = Math.min(0, Math.min.apply(null, vals)), maxV = Math.max(0, Math.max.apply(null, vals));
    var span = maxV - minV || 0.01;
    function Y(v) { return padT + (maxV - v) / span * (H - padT - padB); }
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    [maxV, 0, minV].forEach(function (v) {
      svg.appendChild(el('line', { x1: padL, y1: Y(v), x2: W - padR, y2: Y(v), stroke: v === 0 ? '#D9CFB8' : '#EEE7D6' }));
      var tx = el('text', { x: padL - 6, y: Y(v) + 4, 'text-anchor': 'end', fill: '#8A968F', 'font-size': 9.5 });
      tx.textContent = (v * 100).toFixed(1) + '%';
      svg.appendChild(tx);
    });
    var bw = Math.max(3, (W - padL - padR) / rows.length * 0.68);
    rows.forEach(function (r, i) {
      var cx = padL + (i + 0.5) * (W - padL - padR) / rows.length;
      var y0 = Y(0), y1 = Y(r.ret);
      svg.appendChild(el('rect', {
        x: cx - bw / 2, y: Math.min(y0, y1), width: bw, height: Math.max(1, Math.abs(y1 - y0)),
        rx: 2, fill: r.ret >= 0 ? '#2E7D5B' : '#B4593C', opacity: .85
      }));
      if (rows.length <= 8 || i % Math.ceil(rows.length / 8) === 0) {
        var lb = el('text', { x: cx, y: H - 12, 'text-anchor': 'middle', fill: '#8A968F', 'font-size': 9.5 });
        lb.textContent = r.key.slice(2).replace('-', '.');
        svg.appendChild(lb);
      }
    });
    host.appendChild(svg);
  }

  /* ---------------- file loading ---------------- */
  var dropzone = $('#dropzone');
  var fileInput = $('#fileInput');

  function setStatus(msg, cls) {
    var s = $('#status');
    s.textContent = msg || '';
    s.className = 'status' + (cls ? ' ' + cls : '');
  }

  function loadText(text, name, size, sampleKey) {
    state.text = text;
    state.name = name;
    state.size = size || text.length;
    state.sampleKey = sampleKey || null;
    var parsed;
    try {
      parsed = window.QSA.parseCSV(text);
    } catch (e) {
      setStatus(t('res.status.error') + ' — ' + t('res.err.' + (e.message || 'no_rows')), 'err');
      return;
    }
    var cols = window.QSA.detectColumns(parsed.headers);
    var format = window.QSA.detectFormat(cols, parsed.objects);
    state.detected = { cols: cols, format: format, rows: parsed.objects.length, headers: parsed.headers };
    showDataset();
    $('#settings').hidden = false;
    $('#runBtn').disabled = false;
    var fmtSel = $('#format');
    fmtSel.value = 'auto';
    $('#pnlGrossField').hidden = !(format === 'closed');
    setStatus(t('res.status.parsed', { n: parsed.objects.length }));
    run();
  }

  function colLabel(field) { return t('app.col.' + field); }

  function showDataset() {
    var d = state.detected;
    if (!d) return;
    var box = $('#dataset');
    box.hidden = false;
    $('#dsName').textContent = state.sampleKey ? t(SAMPLES[state.sampleKey].key) : state.name;
    var fmtLabel = d.format === 'fills' ? t('app.formatFills') : d.format === 'closed' ? t('app.formatClosed') : t('app.formatEquity');
    $('#dsMeta').textContent = fmtLabel + ' · ' + d.rows + unitSep() + t('app.rows') +
      (state.size ? ' · ' + (state.size / 1024).toFixed(0) + ' KB' : '');
    var cols = d.cols;
    var chips = '';
    var used = {};
    Object.keys(cols).forEach(function (k) { if (cols[k]) used[cols[k]] = k; });
    d.headers.forEach(function (h) {
      var field = used[h];
      var badge = '';
      if (field) badge = (String(h).trim().toLowerCase() === field) ? ' ✓' : ' <b>→ ' + esc(colLabel(field)) + '</b>';
      chips += '<span class="col">' + esc(h) + badge + '</span>';
    });
    $('#dsCols').innerHTML = chips;
  }

  function readFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setStatus(t('res.err.file_too_big'), 'err'); return; }
    setStatus(t('res.status.reading'));
    var fr = new FileReader();
    fr.onload = function () { loadText(String(fr.result), file.name, file.size, null); };
    fr.onerror = function () { setStatus(t('res.err.read_error'), 'err'); };
    fr.readAsText(file, 'utf-8');
  }

  function loadSample(key) {
    var s = SAMPLES[key];
    if (!s) return;
    setStatus(t('res.status.reading'));
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    fetch(s.file, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.text();
      })
      .then(function (txt) {
        clearTimeout(timer);
        loadText(txt, s.file.split('/').pop(), txt.length, key);
        document.getElementById('analyze').scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function (err) {
        clearTimeout(timer);
        setStatus(t('res.status.error') + ' — ' + s.file + ' (' + (err && err.message ? err.message : 'network') + ')', 'err');
      });
  }

  /* ---------------- run ---------------- */
  function readSettings() {
    return {
      text: state.text,
      capital: $('#capital').value,
      currency: $('#currency').value,
      format: $('#format').value,
      commissionBps: $('#commission').value,
      taxBps: $('#tax').value,
      slippageBps: $('#slippage').value,
      pnlIsGross: $('#pnlGross').value === 'gross'
    };
  }

  function run() {
    if (!state.text) return;
    var s = readSettings();
    state.currency = s.currency;
    var r;
    try {
      r = window.QSA.analyze(s);
    } catch (e) {
      setStatus(t('res.status.error') + ' — ' + (e.message || 'error'), 'err');
      return;
    }
    if (!r.ok) {
      setStatus(t('res.status.error') + ' — ' + t('res.err.' + r.errors[0]), 'err');
      return;
    }
    state.result = r;
    setStatus(t('res.status.done'), 'ok');
    render(r);
    $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------------- render ---------------- */
  function kpi(label, value, sub, cls) {
    return '<div class="kpi"><div class="klabel">' + esc(label) + '</div><div class="kval ' + (cls || '') + '">' +
      value + '</div><div class="ksub">' + (sub || '') + '</div></div>';
  }

  function card(title, sub, body, extraClass) {
    return '<div class="card ' + (extraClass || '') + '"><div class="card-head"><h3>' + esc(title) + '</h3>' +
      (sub ? '<span class="sub">' + sub + '</span>' : '') + '</div>' + body + '</div>';
  }

  function flagValue(f) {
    var v = f.v;
    switch (f.key) {
      case 'edgeDiesAt2x': return fmtNum(v, 2);
      case 'costDrag':
      case 'profitConcentrated':
      case 'deepDrawdown': return fmtPct(v, 1, false);
      case 'smallSample':
      case 'losingStreak':
      case 'openPositions': return fmtNum(v, 0);
      case 'overtrading': return fmtNum(v, 1);
      case 'shortSpan':
      case 'cagrCaveat': return fmtNum(v, 0);
      default: return fmtNum(v, 2);
    }
  }

  /* ---------------- optional share snippets ---------------- */
  function shareSnippets(r, periodLine) {
    var base = 'https://quant-auditor.pages.dev';
    var badge = base + '/badge.svg';
    var link = base + '/?utm_source=badge&utm_medium=readme';
    var md = '[![Statistical Audit Summary — powered by QUANT STRATEGY AUDITOR](' + badge + ')](' + link + ')';
    var html = '<a href="' + link + '"><img src="' + badge + '" alt="Statistical Audit Summary — powered by QUANT STRATEGY AUDITOR" width="320" height="36"></a>';
    var parts = [];
    if (I.lang === 'ko') {
      parts.push('통계 검증 요약 — QUANT STRATEGY AUDITOR');
      parts.push(periodLine);
      if (r.stats) parts.push('왕복 ' + fmtNum(r.stats.n, 0) + '회');
      parts.push('순수익 ' + fmtPct(r.core.totalReturn) + ', 최대낙폭 ' + fmtPct(r.core.mdd, 2, false));
      if (r.stats && isFinite(r.stats.profitFactor)) parts.push('손익비 ' + fmtNum(r.stats.profitFactor, 2));
      parts.push('강건성 ' + r.score.total + '/100');
      parts.push(base);
      parts.push('투자자문이 아닌 과거 기록의 통계입니다.');
    } else {
      parts.push('Statistical Audit Summary — QUANT STRATEGY AUDITOR');
      parts.push(periodLine);
      if (r.stats) parts.push(fmtNum(r.stats.n, 0) + ' round trips');
      parts.push('net ' + fmtPct(r.core.totalReturn) + ', max DD ' + fmtPct(r.core.mdd, 2, false));
      if (r.stats && isFinite(r.stats.profitFactor)) parts.push('PF ' + fmtNum(r.stats.profitFactor, 2));
      parts.push('robustness ' + r.score.total + '/100');
      parts.push(base);
      parts.push('Statistics of a past record, not investment advice.');
    }
    return { md: md, html: html, summary: parts.join(' · ') };
  }

  function shareCard(r, periodLine) {
    var s = shareSnippets(r, periodLine);
    function block(id, label, value) {
      return '<div class="share-block"><label for="snip-' + id + '"><span>' + esc(label) + '</span>' +
        '<button type="button" class="copy-btn" data-copy="' + id + '">' + esc(t('res.copy')) + '</button></label>' +
        '<textarea class="snippet" id="snip-' + id + '" readonly rows="' + (id === 'summary' ? 3 : 2) + '">' + esc(value) + '</textarea></div>';
    }
    return '<div class="badge-preview"><img src="badge.svg" alt="Statistical Audit Summary — QUANT STRATEGY AUDITOR" width="320" height="36">' +
      '<span style="font-size:12.5px;color:var(--muted)">' + esc(t('res.shareDisclaimer')) + '</span></div>' +
      block('md', t('res.shareMd'), s.md) +
      block('html', t('res.shareHtml'), s.html) +
      block('summary', t('res.shareSummary'), s.summary) +
      '<p class="share-note">' + esc(t('res.shareNote')) + '</p>';
  }

  function wireCopy() {
    $$('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ta = document.getElementById('snip-' + btn.getAttribute('data-copy'));
        if (!ta) return;
        function done() {
          var old = btn.textContent;
          btn.textContent = t('res.copied');
          setTimeout(function () { btn.textContent = old; }, 1600);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); document.execCommand('copy'); done(); });
        } else {
          ta.select(); document.execCommand('copy'); done();
        }
      });
    });
  }

  function render(r, keepScroll) {
    var cur = state.currency;
    var out = [];
    var grade = r.score.grade;
    var periodLine = fmtDate(r.firstT) + ' → ' + fmtDate(r.lastT) + ' · ' + spanTxt(r.spanDays);

    out.push('<div class="report-head" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px">' +
      '<div><div class="eyebrow">' + esc(t('res.reportTitle')) + '</div>' +
      '<h2 style="font-size:26px;margin-top:6px;color:var(--green-deep)">' + esc(state.sampleKey ? t(SAMPLES[state.sampleKey].key) : state.name) + '</h2></div>' +
      '<div style="text-align:right;font-size:12px;color:var(--muted);font-family:var(--mono)">' +
      '<div>' + periodLine + '</div><div>' + esc(t('res.generated')) + ' ' + new Date().toISOString().slice(0, 10) + '</div></div></div>');

    out.push('<div class="verdict" data-grade="' + grade + '">' +
      '<div class="score-ring" style="--p:' + r.score.total + '%"><b>' + r.score.total + '</b></div>' +
      '<div><div class="vlabel">' + esc(t('res.verdictLabel')) + '</div>' +
      '<h3>' + esc(t('res.grade.' + grade)) + '</h3>' +
      '<p>' + esc(t('res.gradeDesc.' + grade)) + '</p></div>' +
      '<div class="verdict-side">' + esc(t('res.heuristic')) + '<br>' +
      esc(t('res.scoreOutOf', { score: r.score.total })) + '</div></div>');

    /* KPIs */
    var k = [];
    k.push(kpi(t('res.kpi.total'), fmtPct(r.core.totalReturn), periodLine, r.core.totalReturn >= 0 ? 'pos' : 'neg'));
    k.push(kpi(t('res.kpi.cagr'), r.core.cagr === null ? '—' : fmtPct(r.core.cagr),
      r.spanDays < 90 ? '⚠ ' + spanTxt(r.spanDays) : fmtNum(r.core.years, 2) + (I.lang === 'ko' ? '년' : ' years'),
      r.core.cagr !== null && r.core.cagr >= 0 ? 'pos' : 'neg'));
    k.push(kpi(t('res.kpi.mdd'), fmtPct(r.core.mdd, 2, false), fmtDate(r.core.mddPeak) + ' → ' + fmtDate(r.core.mddTrough), 'neg'));
    k.push(kpi(t('res.kpi.recovery'),
      r.core.recoveryDays === null ? '—' : daysTxt(r.core.recoveryDays),
      r.core.recovered ? t('res.recovered') : t('res.notRecovered')));
    if (r.stats) {
      k.push(kpi(t('res.kpi.winRate'), fmtPct(r.stats.winRate, 1, false), r.stats.wins + ' / ' + r.stats.n));
      k.push(kpi(t('res.kpi.pf'), isFinite(r.stats.profitFactor) ? fmtNum(r.stats.profitFactor, 2) : '∞',
        t('res.trade.avgWin') + ' ' + fmtMoney(r.stats.avgWin, cur) + ' · ' + t('res.trade.avgLoss') + ' ' + fmtMoney(r.stats.avgLoss, cur)));
      k.push(kpi(t('res.kpi.trades'), fmtNum(r.stats.n, 0),
        fmtNum(r.stats.n / Math.max(r.spanDays / 30.44, 0.2), 1) + ' / ' + (I.lang === 'ko' ? '월' : 'mo')));
      k.push(kpi(t('res.kpi.costShare'), r.costShare === null ? '—' : fmtPct(r.costShare, 0, false),
        r.costTotal !== undefined ? fmtMoney(r.costTotal, cur, 0) : '', (r.costShare || 0) > 0.5 ? 'neg' : ''));
    } else {
      k.push(kpi(t('res.kpi.trades'), '—', t('res.noTrades')));
      k.push(kpi(t('res.kpi.costShare'), '—', t('res.costSource.na')));
    }
    out.push('<div class="kpis">' + k.join('') + '</div>');

    /* equity chart */
    var eqSeries = [{ points: r.equity, color: '#1F4D3D', width: 2.2, fill: true }];
    if (r.stress) {
      eqSeries.push({ points: r.stress[2].series, color: '#A9823F', width: 1.6, dash: '5 4' });
    }
    var eqBody = '<div class="legend"><span><i style="background:#1F4D3D"></i>' +
      esc(r.stress ? t('res.stress1') : t('res.equityTitle')) + '</span>' +
      (r.stress ? '<span><i style="background:#A9823F"></i>' + esc(t('res.stress2')) + '</span>' : '') + '</div>' +
      '<div class="chart-wrap" id="eqChart"></div>';
    out.push(card(t('res.equityTitle'), esc(t('res.equitySub')), eqBody));

    /* drawdown + flags */
    var ddSeries = [{ points: r.drawdown.map(function (p) { return { t: p.t, v: p.dd }; }), color: '#B4593C', width: 1.6, fill: true }];
    var ddBody = '<div class="chart-wrap" id="ddChart"></div>';
    var flagsBody;
    if (r.flags.length) {
      flagsBody = '<div class="flags">' + r.flags.map(function (f) {
        return '<div class="flag ' + f.severity + '"><span class="dot"></span><span>' +
          esc(t('res.flag.' + f.key, { v: flagValue(f) })) + '</span></div>';
      }).join('') + '</div>';
    } else {
      flagsBody = '<p style="font-size:13.5px;color:var(--muted);margin-top:8px">' + esc(t('res.noFlags')) + '</p>';
    }
    out.push('<div class="grid-3">' +
      card(t('res.drawdownTitle'), esc(t('res.drawdownSub')), ddBody) +
      card(t('res.flagsTitle'), '', flagsBody) + '</div>');

    /* stress */
    var stressBody;
    if (r.stress) {
      stressBody = '<div class="stress-bars">' + r.stress.map(function (s, i) {
        var cls = (s.totalReturn < 0 || (s.profitFactor !== null && s.profitFactor < 1)) ? ' warn' : '';
        var label = i === 0 ? t('res.stress1') : i === 1 ? t('res.stress15') : t('res.stress2');
        return '<div class="stress-card' + cls + '"><div class="sc-mult">' + esc(label) + '</div>' +
          '<div class="sc-val ' + (s.totalReturn >= 0 ? 'pos' : 'neg') + '">' + fmtPct(s.totalReturn) + '</div>' +
          '<div class="sc-sub">' + (s.profitFactor === null ? '' : esc(t('res.stressPF', { v: isFinite(s.profitFactor) ? fmtNum(s.profitFactor, 2) : '∞' }))) +
          ' · ' + esc(t('res.stressMDD', { v: fmtPct(s.mdd, 1, false) })) + '</div></div>';
      }).join('') + '</div>' + '<p class="legend-note">' + esc(t('res.stressNote')) + '</p>';
    } else {
      stressBody = '<p style="font-size:13.5px;color:var(--muted);margin-top:8px">' + esc(t('res.stressUnavailable')) + '</p>';
    }
    out.push(card(t('res.stressTitle'), esc(t('res.stressSub')), stressBody));

    /* monthly + yearly */
    var months = r.monthly.slice(-24);
    var mrows = months.map(function (m) {
      return '<tr><td>' + esc(m.key) + '</td><td class="num ' + (m.ret >= 0 ? 'pos' : 'neg') + '">' + fmtPct(m.ret) + '</td>' +
        '<td class="num">' + (m.trades === undefined ? '—' : m.trades) + '</td>' +
        '<td class="num">' + (m.winRate === null || m.winRate === undefined ? '—' : fmtPct(m.winRate, 0, false)) + '</td></tr>';
    }).join('');
    var monthBody = '<div class="tbl-wrap"><table><thead><tr><th>' + esc(t('res.tbl.month')) + '</th><th class="num">' +
      esc(t('res.tbl.ret')) + '</th><th class="num">' + esc(t('res.tbl.trades')) + '</th><th class="num">' +
      esc(t('res.tbl.win')) + '</th></tr></thead><tbody>' + mrows + '</tbody></table></div>';
    out.push('<div class="grid-3">' +
      card(t('res.monthlyTitle'), esc(t('res.monthlySub')),
        '<div class="chart-wrap" id="monthChart"></div>' + monthBody) +
      card(t('res.tradesTitle'), '', tradeStatsBody(r, cur)) + '</div>');

    /* yearly */
    var yrows = r.yearly.map(function (y) {
      return '<tr><td>' + esc(y.key) + '</td><td class="num ' + (y.ret >= 0 ? 'pos' : 'neg') + '">' + fmtPct(y.ret) + '</td>' +
        '<td class="num">' + fmtMoney(y.end, cur, 0) + '</td></tr>';
    }).join('');
    out.push(card(t('res.yearlyTitle'), '', '<div class="tbl-wrap"><table><thead><tr><th>' + esc(t('res.tbl.year')) +
      '</th><th class="num">' + esc(t('res.tbl.ret')) + '</th><th class="num">' + esc(t('res.tbl.equity')) +
      '</th></tr></thead><tbody>' + yrows + '</tbody></table></div>'));

    /* score breakdown */
    var partNames = { sample: 'res.part.sample', costPF: 'res.part.costPF', costRetention: 'res.part.costRetention', drawdown: 'res.part.drawdown', concentration: 'res.part.concentration' };
    var s1 = r.stress ? r.stress[0] : null;
    var s2 = r.stress ? r.stress[2] : null;
    var retention = (s1 && s2 && s1.totalReturn > 0) ? s2.totalReturn / s1.totalReturn : null;
    var prow = r.score.parts.map(function (p) {
      var val;
      if (p.key === 'sample') val = r.stats ? fmtNum(r.stats.n, 0) + (I.lang === 'ko' ? '건' : ' trades') : spanTxt(r.spanDays);
      else if (p.key === 'costPF') val = s2 && s2.profitFactor !== null ? fmtNum(s2.profitFactor, 2) : t('res.partNotAssessed');
      else if (p.key === 'costRetention') val = retention === null ? t('res.partNotAssessed') : fmtPct(retention, 0, false);
      else if (p.key === 'drawdown') val = fmtPct(-Math.abs(r.core.mdd), 1, false);
      else val = r.top5Share === undefined || r.top5Share === null ? t('res.partNotAssessed') : fmtPct(r.top5Share, 0, false);
      var pts = (p.assessed === false ? '≈' : '') + p.points + ' / ' + p.max;
      return '<tr><td>' + esc(t(partNames[p.key])) + '</td><td>' + esc(val) + '</td><td class="num">' + pts + '</td></tr>';
    }).join('');
    var bdBody = '<div class="tbl-wrap"><table><thead><tr><th>' + esc(t('res.breakdownCol.part')) + '</th><th>' +
      esc(t('res.breakdownCol.value')) + '</th><th class="num">' + esc(t('res.breakdownCol.points')) +
      '</th></tr></thead><tbody>' + prow + '</tbody></table></div>';
    var hasNeutral = r.score.parts.some(function (p) { return p.assessed === false; });
    out.push(card(t('res.breakdownTitle'), '',
      bdBody + (hasNeutral ? '<p class="legend-note">' + esc(t('res.neutralNote')) + '</p>' : '')));

    /* notes */
    var notes = [];
    if (r.skipped) notes.push(t('res.rowsSkipped', { n: r.skipped }));
    if (r.openQty) notes.push(t('res.openLots', { n: r.openQty }));
    notes.push(t('res.assumptionLine', {
      c: r.assumptions.commissionBps, t: r.assumptions.taxBps, s: r.assumptions.slippageBps
    }) + ' (' + esc(t('res.costSource.' + (r.costSource || 'none'))) + ')');
    out.push('<p class="legend-note">' + notes.map(esc).join(' · ') + '</p>');
    out.push('<div class="disclaimer">' + esc(t('res.disclaimer')) + '</div>');
    out.push(card(t('res.shareTitle'), esc(t('res.shareSub')), shareCard(r, periodLine)));
    out.push('<div class="results-actions">' +
      '<button type="button" class="btn btn-primary btn-sm" id="printBtn">' + esc(t('res.print')) + '</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="csvBtn">' + esc(t('res.download')) + '</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="againBtn">' + esc(t('res.newAudit')) + '</button>' +
      '</div>');

    var box = $('#results');
    box.innerHTML = out.join('');
    box.hidden = false;

    var tickFmt = r.spanDays <= 120
      ? function (ms) { return fmtDate(ms).slice(5); }
      : function (ms) { return fmtDate(ms).slice(0, 7); };
    drawLine($('#eqChart'), eqSeries, {
      height: 270, fmtY: function (v) { return fmtCompact(v); }, fmtT: tickFmt, tooltip: true
    });
    drawLine($('#ddChart'), ddSeries, {
      height: 270, includeZero: true, fmtT: tickFmt, fmtY: function (v) { return (v * 100).toFixed(1) + '%'; }
    });
    drawBars($('#monthChart'), r.monthly.slice(-24), { height: 200 });

    wireCopy();
    $('#printBtn').onclick = function () { window.print(); };
    $('#csvBtn').onclick = function () { downloadCSV(); };
    $('#againBtn').onclick = function () {
      document.getElementById('analyze').scrollIntoView({ behavior: 'smooth' });
      fileInput.click();
    };
    if (!keepScroll) { /* caller handles scroll */ }
  }

  function tradeStatsBody(r, cur) {
    if (!r.stats) return '<p style="font-size:13.5px;color:var(--muted);margin-top:8px">' + esc(t('res.noTrades')) + '</p>';
    var s = r.stats;
    var rows = [
      [t('res.trade.avgWin'), fmtMoney(s.avgWin, cur), s.avgWin >= 0 ? 'pos' : 'neg'],
      [t('res.trade.avgLoss'), fmtMoney(s.avgLoss, cur), 'neg'],
      [t('res.trade.payoff'), s.payoff === null ? '—' : fmtNum(s.payoff, 2), ''],
      [t('res.trade.expectancy'), fmtMoney(s.expectancy, cur), s.expectancy >= 0 ? 'pos' : 'neg'],
      [t('res.trade.consec'), fmtNum(s.maxConsecLosses, 0), ''],
      [t('res.trade.best'), fmtMoney(s.best, cur), 'pos'],
      [t('res.trade.worst'), fmtMoney(s.worst, cur), 'neg'],
      [t('res.trade.hold'), s.avgHoldDays === null ? '—' : daysTxt(s.avgHoldDays), ''],
      [t('res.trade.totalCost'), fmtMoney(r.costTotal, cur, 0), ''],
      [t('res.trade.grossProfit'), fmtMoney(r.grossTotal, cur, 0), ''],
      [t('res.trade.netProfit'), fmtMoney(r.core.netProfit, cur, 0), r.core.netProfit >= 0 ? 'pos' : 'neg']
    ];
    return '<div class="tbl-wrap"><table><tbody>' + rows.map(function (row) {
      return '<tr><td>' + esc(row[0]) + '</td><td class="num ' + row[2] + '">' + esc(row[1]) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  function downloadCSV() {
    if (!state.result) return;
    var csv = window.QSA.summaryCSV(state.result);
    var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'strategy-audit-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  /* ---------------- wiring ---------------- */
  document.addEventListener('DOMContentLoaded', function () {
    I.initLang();
    localize();

    $$('.lang button').forEach(function (b) {
      b.addEventListener('click', function () {
        I.setLang(b.getAttribute('data-lang'));
        localize();
        if (state.result) render(state.result);
      });
    });

    $('#browseBtn').addEventListener('click', function (e) { e.stopPropagation(); fileInput.click(); });
    dropzone.addEventListener('click', function (e) {
      if (e.target.closest('.sample-btn')) return;
      fileInput.click();
    });
    dropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) { e.preventDefault(); dropzone.classList.remove('drag'); });
    });
    dropzone.addEventListener('drop', function (e) {
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readFile(f);
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) readFile(fileInput.files[0]);
      fileInput.value = '';
    });

    $$('.sample-btn').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        loadSample(b.getAttribute('data-sample'));
      });
    });
    $('#heroSample').addEventListener('click', function () { loadSample('executions'); });

    $('#runBtn').addEventListener('click', run);

    var debounce;
    ['capital', 'commission', 'tax', 'slippage'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () {
        clearTimeout(debounce);
        debounce = setTimeout(function () { if (state.result) run(); }, 400);
      });
    });
    ['currency', 'format', 'pnlGross'].forEach(function (id) {
      $('#' + id).addEventListener('change', function () {
        $('#pnlGrossField').hidden = !($('#format').value === 'closed' || (state.detected && state.detected.format === 'closed'));
        if (state.result) run();
      });
    });

    var pending = null, pendingName = null;
    try {
      pending = sessionStorage.getItem('qsa.pendingText');
      pendingName = sessionStorage.getItem('qsa.pendingName');
      if (pending) {
        sessionStorage.removeItem('qsa.pendingText');
        sessionStorage.removeItem('qsa.pendingName');
      }
    } catch (e) {}
    if (pending) {
      setTimeout(function () { loadText(pending, pendingName || 'uploaded.csv', pending.length, null); }, 80);
    } else {
      var qs = new URLSearchParams(window.location.search);
      var demo = qs.get('sample');
      if (demo && SAMPLES[demo]) setTimeout(function () { loadSample(demo); }, 120);
    }

    $('#contactForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#cName').value.trim();
      var email = $('#cEmail').value.trim();
      var plan = $('#cPlan').value;
      var msg = $('#cMsg').value.trim();
      var subject = 'Quant Strategy Auditor — ' + plan;
      var body = (I.lang === 'ko' ? '이름: ' : 'Name: ') + name + '\n' +
        (I.lang === 'ko' ? '메일: ' : 'Email: ') + email + '\n' +
        (I.lang === 'ko' ? '관심: ' : 'Interest: ') + plan + '\n\n' + msg;
      window.location.href = 'mailto:contact@mbent.co.kr?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    });
  });
})();
