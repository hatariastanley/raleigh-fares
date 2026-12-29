(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var QUARTERS = { Q1: 'Jan–Mar', Q2: 'Apr–Jun', Q3: 'Jul–Sep', Q4: 'Oct–Dec' };
  var COUNTRY_NAMES = { US: 'United States', MX: 'Mexico', CA: 'Canada' };
  var COUNTRY_ALIASES = { US: 'usa united states america us', MX: 'mexico mx', CA: 'canada ca' };
  var TRIP_LABELS = { 'theme-park': 'Theme park', beach: 'Beach', city: 'City', family: 'Family', mountains: 'Mountains', nature: 'Nature' };
  var STORE_KEY = 'rdu-fare-tracker:v1';

  var params = new URLSearchParams(window.location.search);
  var FIXTURE = params.get('fixture') === '1';
  var DATA_URL = FIXTURE ? 'dev/fixture.json' : 'data.json';

  var data = null;
  var PARTY = 5;
  var wish = new Set();
  var been = new Set();
  var storageOk = true;
  var detailCache = new Map();
  var rowRefs = new Map();
  var filtersOpen = false;
  var mobileMq = window.matchMedia('(max-width: 860px)');

  var state = {
    q: '',
    country: '',
    lowcost: false,
    airline: '',
    nonstop: false,
    trip: '',
    max: '',
    breaks: false,
    below: false,
    wishOnly: false,
    hideBeen: false,
    sort: 'discount',
    expanded: new Set()
  };

  var $ = function (id) { return document.getElementById(id); };
  var qInput = $('q');
  var sortSel = $('sort');
  var airlineSel = $('airline');
  var tripSel = $('trip');
  var maxInput = $('max');
  var lowcostBox = $('lowcost');
  var nonstopBox = $('nonstop');
  var breaksBox = $('breaks');
  var belowBox = $('below');
  var wishBox = $('wish');
  var hideBox = $('hide');
  var clearBtn = $('clear-filters');
  var panelClearBtn = $('clear-filters-panel');
  var emptyClearBtn = $('empty-clear');
  var filtersToggle = $('filters-toggle');
  var filtersCount = $('filters-count');
  var filterPanel = $('filter-panel');
  var rowsEl = $('rows');
  var boardWrap = $('board-wrap');
  var emptyState = $('empty-state');
  var emptyDetail = $('empty-detail');
  var resultCount = $('result-count');
  var activeFiltersEl = $('active-filters');
  var noticesEl = $('notices');
  var faresUpdatedEl = $('fares-updated');
  var fixtureBanner = $('fixture-banner');
  var storageNote = $('storage-note');
  var loadError = $('load-error');
  var loadErrorText = $('load-error-text');
  var feesWrap = $('fees-wrap');
  var breaksList = $('breaks-list');
  var footerSource = $('footer-source');
  var bestDeals = $('best-deals');
  var dealsList = $('deals-list');
  var noSchoolDeals = $('no-school-deals');
  var noSchoolList = $('no-school-list');
  var dealsRow = $('deals-row');

  /* ---------- small helpers ---------- */

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function money(n) {
    if (!isNum(n)) return '—';
    var rounded = Math.round(n * 100) / 100;
    var opts = Number.isInteger(rounded)
      ? { maximumFractionDigits: 0 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return '$' + rounded.toLocaleString('en-US', opts);
  }

  function wholeMoney(n) {
    if (!isNum(n) || n <= 0) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function parseDay(s) {
    if (typeof s !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function parseAnyDate(s) {
    if (typeof s !== 'string' || !s) return null;
    var m = /^(\d{4})-(\d{2})$/.exec(s);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, 1);
    return parseDay(s);
  }

  function fmtDayShort(s) {
    var d = parseAnyDate(s);
    if (!d) return String(s == null ? '' : s);
    return MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function fmtDayLong(s) {
    var d = parseAnyDate(s);
    if (!d) return String(s == null ? '' : s);
    return MONTHS_LONG[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }

  function fmtDayMonth(s) {
    var d = parseAnyDate(s);
    if (!d) return String(s == null ? '' : s);
    return MONTHS[d.getMonth()] + ' ' + d.getDate();
  }

  function fmtMonth(s) {
    var d = parseAnyDate(s);
    if (!d) return String(s == null ? '' : s);
    return MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function fmtRange(a, b) {
    var da = parseDay(a);
    var db = parseDay(b);
    if (!da && !db) return [a, b].filter(Boolean).join(' – ');
    if (!da) return fmtDayShort(b);
    if (!db) return fmtDayShort(a);
    var sameYear = da.getFullYear() === db.getFullYear();
    var sameMonth = sameYear && da.getMonth() === db.getMonth();
    var mA = MONTHS[da.getMonth()];
    var mB = MONTHS[db.getMonth()];
    if (sameMonth) {
      if (da.getDate() === db.getDate()) return mA + ' ' + da.getDate() + ', ' + da.getFullYear();
      return mA + ' ' + da.getDate() + '–' + db.getDate() + ', ' + da.getFullYear();
    }
    if (sameYear) return mA + ' ' + da.getDate() + ' – ' + mB + ' ' + db.getDate() + ', ' + da.getFullYear();
    return mA + ' ' + da.getDate() + ', ' + da.getFullYear() + ' – ' + mB + ' ' + db.getDate() + ', ' + db.getFullYear();
  }

  function daysBetween(a, b) {
    var da = parseDay(a);
    var db = parseDay(b);
    if (!da || !db) return null;
    return Math.round((db - da) / 86400000) + 1;
  }

  function quarterRange(q) {
    return QUARTERS[q] || q || '';
  }

  function pctPhrase(index) {
    var diff = Math.round(index) - 100;
    if (diff === 0) return 'at average';
    return Math.abs(diff) + '% ' + (diff > 0 ? 'above' : 'below') + ' average';
  }

  function tripLabel(t) {
    return TRIP_LABELS[t] || (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');
  }

  function countryName(code) {
    return COUNTRY_NAMES[code] || code || '';
  }

  function stopsText(stops) {
    if (stops === 0) return 'Nonstop';
    if (isNum(stops)) return stops + ' stop' + (stops === 1 ? '' : 's');
    return 'Stops not listed';
  }

  function basisLabel(basis) {
    if (basis === 'typical_range') return 'typical range';
    if (basis === 'tracked_history') return 'our weekly checks';
    return '';
  }

  function schoolDaysText(n) {
    return 'Misses ' + n + ' school day' + (n === 1 ? '' : 's');
  }

  function safeHttps(url) {
    if (typeof url !== 'string' || !url) return null;
    try {
      var u = new URL(url, window.location.href);
      return u.protocol === 'https:' ? u.href : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- DOM builders ---------- */

  function el(tag, attrs) {
    var node = document.createElement(tag);
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'hidden') node.hidden = true;
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    appendKids(node, kids);
    return node;
  }

  function appendKids(node, kids) {
    kids.forEach(function (kid) {
      if (kid == null || kid === false) return;
      if (Array.isArray(kid)) { appendKids(node, kid); return; }
      node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    });
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    var kids = Array.prototype.slice.call(arguments, 2);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'text') node.textContent = v;
        else node.setAttribute(k, String(v));
      });
    }
    appendKids(node, kids);
    return node;
  }

  function iconStar(filled) {
    return svgEl('svg', { viewBox: '0 0 16 16', width: '13', height: '13', 'aria-hidden': 'true', focusable: 'false' },
      svgEl('path', {
        d: 'M8 1.7l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.5l-3.8 2 .7-4.3-3.1-3 4.3-.6z',
        fill: filled ? 'currentColor' : 'none',
        stroke: 'currentColor',
        'stroke-width': '1.4',
        'stroke-linejoin': 'round'
      }));
  }

  function iconCheck() {
    return svgEl('svg', { viewBox: '0 0 16 16', width: '13', height: '13', 'aria-hidden': 'true', focusable: 'false' },
      svgEl('path', {
        d: 'M2.8 8.6l3.4 3.4 7-8.2',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.9',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round'
      }));
  }

  function iconChevron() {
    return svgEl('svg', { viewBox: '0 0 12 8', width: '10', height: '10', 'aria-hidden': 'true', focusable: 'false' },
      svgEl('path', {
        d: 'M1 1.5 6 6.5 11 1.5',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round'
      }));
  }

  function iconExternal() {
    return svgEl('svg', { viewBox: '0 0 12 12', width: '11', height: '11', 'aria-hidden': 'true', focusable: 'false' },
      svgEl('path', {
        d: 'M4.5 1.5h6v6M10.5 1.5 4 8',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round'
      }));
  }

  function extLink(url, text, cls) {
    var a = el('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer' });
    a.append(document.createTextNode(text), el('span', { class: 'sr-only', text: ' (opens in a new tab)' }), iconExternal());
    return a;
  }

  /* ---------- storage ---------- */

  function loadMarks() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.wish)) parsed.wish.forEach(function (v) { if (typeof v === 'string') wish.add(v); });
        if (parsed && Array.isArray(parsed.been)) parsed.been.forEach(function (v) { if (typeof v === 'string') been.add(v); });
      }
    } catch (e) {
      storageOk = false;
      showStorageNote();
    }
  }

  function saveMarks() {
    if (!storageOk) return;
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({ wish: Array.from(wish), been: Array.from(been) }));
    } catch (e) {
      storageOk = false;
      showStorageNote();
    }
  }

  function showStorageNote() {
    storageNote.hidden = false;
  }

  /* ---------- data helpers ---------- */

  /* ---------- per-quote freshness and departure, judged in the browser at view time ---------- */

  var FRESH_DAYS = 10;

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function quoteCheckedAt(q) {
    var ts = q && (q.observed_at || q.pricing_observed_at || q.family_observed_at);
    if (!ts) return null;
    var t = Date.parse(ts);
    return isNaN(t) ? null : t;
  }

  function isStaleQuote(q) {
    var t = quoteCheckedAt(q);
    if (t == null) return false;
    return (Date.now() - t) > FRESH_DAYS * 86400000;
  }

  function isDeparted(q) {
    return !!(q && q.depart && String(q.depart).slice(0, 10) < todayKey());
  }

  function staleNote(q) {
    var ts = q && (q.observed_at || q.pricing_observed_at || q.family_observed_at);
    return 'Checked ' + fmtDayMonth(ts) + ', may have changed';
  }

  function liveQuotes(d) {
    var qs = Array.isArray(d && d.quotes) ? d.quotes : [];
    return qs.filter(function (q) { return q && !isDeparted(q); });
  }

  function bestQuote(d) {
    var qs = liveQuotes(d);
    if (!qs.length) return null;
    var idx = d.best_quote_index;
    var orig = Array.isArray(d.quotes) ? d.quotes[idx] : null;
    if (Number.isInteger(idx) && orig && qs.indexOf(orig) !== -1 && (isNum(orig.price_pp) || familyTotal(orig) != null)) {
      return orig;
    }
    var best = null;
    var bestDisc = null;
    var bestTotal = null;
    qs.forEach(function (q) {
      if (!(isNum(q.price_pp) || familyTotal(q) != null)) return;
      var disc = discountOf(q);
      var t = familyTotal(q);
      var total = t ? t.amount : Infinity;
      if (disc != null) {
        if (bestDisc == null || disc > bestDisc || (disc === bestDisc && total < bestTotal)) {
          best = q; bestDisc = disc; bestTotal = total;
        }
      } else if (bestDisc == null) {
        if (best == null || total < bestTotal) { best = q; bestTotal = total; }
      }
    });
    return best;
  }

  function fareForDiscount(q) {
    if (!q) return null;
    if (isNum(q.fare_for_discount_pp) && q.fare_for_discount_pp > 0) return q.fare_for_discount_pp;
    if (q.family_total_basis === 'quoted' && isNum(q.family_total) && q.family_total > 0) return q.family_total / PARTY;
    if (isNum(q.price_pp) && q.price_pp > 0) return q.price_pp;
    return null;
  }

  function perPersonOf(q) {
    if (!q) return null;
    if (q.family_total_basis === 'quoted') return fareForDiscount(q);
    return isNum(q.price_pp) && q.price_pp > 0 ? q.price_pp : null;
  }

  function discountOf(q) {
    if (!q) return null;
    if (isNum(q.discount_pct)) return q.discount_pct;
    var f = fareForDiscount(q);
    if (isNum(q.normal_pp) && q.normal_pp > 0 && f != null) {
      return Math.round((q.normal_pp - f) / q.normal_pp * 100);
    }
    return null;
  }

  function familyTotal(q) {
    if (!q) return null;
    if (isNum(q.family_total) && q.family_total > 0) {
      return { amount: q.family_total, basis: q.family_total_basis === 'estimate' ? 'estimate' : 'quoted' };
    }
    if (isNum(q.price_pp) && q.price_pp > 0) {
      return { amount: q.price_pp * PARTY, basis: 'estimate' };
    }
    return null;
  }

  function normalTotal(q) {
    if (!q || !isNum(q.normal_pp) || q.normal_pp <= 0) return null;
    return Math.round(q.normal_pp * PARTY);
  }

  function savingForFive(q) {
    var nt = normalTotal(q);
    var t = familyTotal(q);
    if (nt == null || !t) return null;
    return nt - Math.round(t.amount);
  }

  function discountPhrase(disc) {
    if (disc == null) return '';
    if (disc > 0) return disc + '% below normal';
    if (disc < 0) return Math.abs(disc) + '% above normal';
    return 'At normal';
  }

  function savingPhrase(q) {
    var sv = savingForFive(q);
    if (sv == null) return '';
    if (sv > 0) return 'about ' + money(sv) + ' less for five';
    if (sv < 0) return 'about ' + money(-sv) + ' more for five';
    return 'same as normal for five';
  }

  function familyFlight(q) {
    if (!q) return { airline: null, stops: null };
    if (q.family_total_basis === 'quoted') {
      return {
        airline: q.family_airline || q.airline || null,
        stops: q.family_stops != null ? q.family_stops : q.stops
      };
    }
    return { airline: q.airline || null, stops: q.stops };
  }

  function totalOf(d) {
    return familyTotal(bestQuote(d));
  }

  function discOf(d) {
    return discountOf(bestQuote(d));
  }

  function haystack(d) {
    var parts = [d.city, d.region, d.iata, countryName(d.country), d.country, COUNTRY_ALIASES[d.country] || ''];
    return norm(parts.filter(Boolean).join(' '));
  }

  /* ---------- price scale (the one memorable element) ---------- */

  function buildScale(d, q) {
    var W = 220, H = 46, X0 = 10, X1 = 210, Y = 28;
    var dot = d.dot_average && isNum(d.dot_average.round_trip) && d.dot_average.round_trip > 0 ? Math.round(d.dot_average.round_trip) : null;
    var cur = q ? perPersonOf(q) : null;
    var low = q && isNum(q.typical_low) && q.typical_low > 0 ? q.typical_low : null;
    var high = q && isNum(q.typical_high) && q.typical_high > 0 ? q.typical_high : null;
    var hasBand = low != null && high != null && high >= low;
    var vals = [];
    if (cur != null) vals.push(cur);
    if (dot != null) vals.push(dot);
    if (hasBand) { vals.push(low); vals.push(high); }
    if (!vals.length) return el('span', { class: 'scale-empty', text: '—' });

    var min = Math.min.apply(null, vals);
    var max = Math.max.apply(null, vals);
    if (max === min) { min = Math.max(0, min - 20); max = max + 20; }
    var pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
    var x = function (v) { return X0 + ((v - min) / (max - min)) * (X1 - X0); };

    var labelParts = [];
    labelParts.push(cur != null ? 'current fare ' + wholeMoney(cur) + ' per person' : 'no fare checked yet');
    if (hasBand) labelParts.push('typical range ' + wholeMoney(low) + ' to ' + wholeMoney(high));
    if (dot != null) labelParts.push('average paid by all travelers ' + wholeMoney(dot));
    var aria = 'Price scale for ' + d.city + ': ' + labelParts.join(', ') + '.';

    var s = svgEl('svg', { class: 'scale-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': aria });

    if (hasBand) {
      s.append(svgEl('rect', {
        class: 'scale-band',
        x: x(low).toFixed(1),
        y: Y - 7,
        width: Math.max(2, x(high) - x(low)).toFixed(1),
        height: 14,
        rx: 2
      }));
    }
    s.append(svgEl('line', { class: 'scale-line', x1: X0, y1: Y, x2: X1, y2: Y }));
    if (dot != null) {
      var tx = x(dot);
      s.append(svgEl('line', { class: 'scale-tick', x1: tx.toFixed(1), y1: 15, x2: tx.toFixed(1), y2: 41 }));
      var tickText = 'Average paid ' + wholeMoney(dot);
      var halfW = (tickText.length * 5.4) / 2;
      var lx = Math.max(4 + halfW, Math.min(W - 4 - halfW, tx));
      s.append(svgEl('text', { class: 'scale-tick-label', x: lx.toFixed(1), y: 11, 'text-anchor': 'middle', text: tickText }));
    }
    if (cur != null) {
      var disc = discountOf(q);
      var isDeal = disc != null && disc > 0 && !isStaleQuote(q);
      s.append(svgEl('circle', {
        class: 'scale-dot ' + (isDeal ? 'is-deal' : 'is-plain'),
        cx: x(cur).toFixed(1),
        cy: Y,
        r: 5.5
      }));
    }
    return s;
  }

  /* ---------- per-trip history chart ---------- */

  function checkDayKey(observedAt) {
    if (typeof observedAt !== 'string') return null;
    var m = /^(\d{4}-\d{2}-\d{2})/.exec(observedAt);
    return m ? m[1] : null;
  }

  function quoteHistoryPoints(q) {
    var raw = Array.isArray(q.history) ? q.history : [];
    var byDay = new Map();
    raw.forEach(function (h) {
      if (!h || !h.observed_at) return;
      var day = checkDayKey(h.observed_at);
      var t = Date.parse(h.observed_at);
      if (!day || isNaN(t)) return;
      var total = isNum(h.family_total) && h.family_total > 0
        ? h.family_total
        : (isNum(h.price_pp) && h.price_pp > 0 ? h.price_pp * PARTY : null);
      if (total == null) return;
      var prev = byDay.get(day);
      if (!prev || t >= prev.t) {
        byDay.set(day, {
          day: day, t: t, raw: h.observed_at, total: total,
          price_pp: isNum(h.price_pp) ? h.price_pp : null,
          source: h.source || null
        });
      }
    });
    return Array.from(byDay.values()).sort(function (a, b) { return a.t - b.t; });
  }

  function buildQuoteHistory(q) {
    var pts = quoteHistoryPoints(q);
    if (pts.length < 2) return null;
    var values = pts.map(function (p) { return p.total; });
    var latest = values[values.length - 1];
    var prior = values.slice(0, -1);
    var avg = prior.reduce(function (a, b) { return a + b; }, 0) / prior.length;
    var pct = avg > 0 ? Math.round((latest - avg) / avg * 100) : 0;
    var trend;
    if (Math.abs(pct) < 3) trend = 'about the same as';
    else if (pct < 0) trend = Math.abs(pct) + '% lower than';
    else trend = pct + '% higher than';
    var trendText = 'Today’s total is ' + trend + ' the two-month average of ' + money(Math.round(avg)) + '.';
    var captionText = 'Price history for this trip (total for five): ' + pts.length + ' check days, ' +
      money(values[0]) + ' on ' + fmtDayShort(pts[0].raw) + ' to ' + money(latest) + ' on ' + fmtDayShort(pts[pts.length - 1].raw) + '.';

    var W = 320, H = 136, L = 50, R = 10, T = 14, B = 26;
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    if (max === min) { min = Math.max(0, min - 20); max = max + 20; }
    var pad = (max - min) * 0.12;
    min -= pad;
    max += pad;
    var x = function (i) { return L + (i / (pts.length - 1)) * (W - L - R); };
    var y = function (v) { return T + (1 - (v - min) / (max - min)) * (H - T - B); };

    var aria = captionText + ' ' + trendText;
    var s = svgEl('svg', { class: 'history-chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': aria });

    [max, min].forEach(function (v) {
      s.append(svgEl('line', { class: 'hist-grid', x1: L, y1: y(v).toFixed(1), x2: W - R, y2: y(v).toFixed(1) }));
      s.append(svgEl('text', { class: 'hist-axis-label', x: L - 6, y: (y(v) + 4).toFixed(1), 'text-anchor': 'end', text: wholeMoney(Math.round(v)) }));
    });

    var ay = y(avg);
    s.append(svgEl('line', { class: 'hist-avg', x1: L, y1: ay.toFixed(1), x2: W - R, y2: ay.toFixed(1) }));
    s.append(svgEl('text', { class: 'hist-avg-label', x: W - R, y: (ay - 5).toFixed(1), 'text-anchor': 'end', text: '2-mo avg ' + wholeMoney(Math.round(avg)) }));

    var dPath = pts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(values[i]).toFixed(1); }).join(' ');
    s.append(svgEl('path', { class: 'hist-line', d: dPath }));
    s.append(svgEl('circle', { class: 'hist-dot', cx: x(0).toFixed(1), cy: y(values[0]).toFixed(1), r: 3 }));
    s.append(svgEl('circle', { class: 'hist-dot-latest', cx: x(pts.length - 1).toFixed(1), cy: y(latest).toFixed(1), r: 4 }));

    s.append(svgEl('text', { class: 'hist-axis-label', x: L, y: H - 7, 'text-anchor': 'start', text: fmtDayMonth(pts[0].raw) }));
    s.append(svgEl('text', { class: 'hist-axis-label', x: W - R, y: H - 7, 'text-anchor': 'end', text: fmtDayMonth(pts[pts.length - 1].raw) }));

    var wrap = el('div', { class: 'quote-history' });
    wrap.append(el('p', { class: 'quote-history-caption', text: captionText }));
    wrap.append(el('p', { class: 'quote-history-trend', text: trendText }));
    wrap.append(s);
    return wrap;
  }

  /* ---------- detail panel ---------- */

  function airlineStatus(a) {
    var st = String(a.status || '').toLowerCase();
    var start = a.start ? fmtDayShort(a.start) : null;
    var end = a.end ? fmtDayShort(a.end) : null;
    var today = new Date().toISOString().slice(0, 10);
    var endPast = !!(a.end && String(a.end).slice(0, 10) < today);
    if (st === 'operating') {
      if (start && end) return endPast ? 'Ended ' + end : 'Flying ' + start + ' – ' + end;
      if (start) return 'Flying from ' + start;
      if (end) return endPast ? 'Ended ' + end : 'Flying until ' + end;
      return 'Flying now';
    }
    if (st === 'seasonal') {
      if (start && end) return 'Seasonal: ' + start + ' – ' + end;
      if (start) return 'Seasonal from ' + start;
      if (end) return 'Seasonal until ' + end;
      return 'Seasonal';
    }
    if (st === 'announced') return start ? 'Starts ' + start : 'Announced';
    return a.status || '';
  }

  function buildQuoteItem(q) {
    var li = el('li', { class: 'quote' });
    var main = el('div', { class: 'quote-main' });
    var dates = el('div', { class: 'quote-dates' }, fmtRange(q.depart, q.return));
    var missed = isNum(q.school_days_missed) ? q.school_days_missed : null;
    if (q.window === 'school_break') {
      dates.append(el('span', { class: 'quote-window is-break', text: q.break_name ? 'School break: ' + q.break_name : 'School break' }));
    } else if (missed != null && missed > 0) {
      dates.append(el('span', { class: 'quote-window is-missed', text: schoolDaysText(missed) }));
    } else {
      dates.append(el('span', { class: 'quote-window', text: 'Any dates' }));
    }
    main.append(dates);

    var total = familyTotal(q);
    var fam = familyFlight(q);
    var figs = el('div', { class: 'quote-figures' });
    if (total) {
      var totalText = total.basis === 'estimate' ? 'about ' + money(total.amount) : money(total.amount);
      figs.append(el('span', { class: 'quote-figure-lead' }, el('strong', { text: totalText }), ' ', el('small', { text: 'for five, ' + (total.basis === 'estimate' ? 'estimate' : 'quoted') })));
    }
    if (isNum(q.price_pp) && q.price_pp > 0) {
      figs.append(el('span', {}, el('small', { text: 'If one person books alone: ' }), el('strong', { text: wholeMoney(q.price_pp) })));
    }
    main.append(figs);

    var flightLine = el('div', { class: 'quote-airline' });
    if (total && total.basis === 'quoted') {
      flightLine.textContent = 'Five-seat quote: ' + (fam.airline || 'Airline not listed') + ' · ' + stopsText(fam.stops);
    } else {
      flightLine.textContent = 'One-seat fare: ' + (q.airline || 'Airline not listed') + ' · ' + stopsText(q.stops);
    }
    main.append(flightLine);

    var figs2 = el('div', { class: 'quote-figures' });
    if (isNum(q.normal_pp) && q.normal_pp > 0) {
      var nt = normalTotal(q);
      var normalNote = 'per person' + (nt != null ? ' · ' + money(nt) + ' for five' : '') + (basisLabel(q.normal_basis) ? ' · ' + basisLabel(q.normal_basis) : '');
      figs2.append(el('span', {}, el('small', { text: 'Normal ' }), el('strong', { text: wholeMoney(q.normal_pp) }), ' ', el('small', { text: normalNote })));
    } else {
      figs2.append(el('span', {}, el('small', { text: 'Not enough price history yet' })));
    }
    main.append(figs2);

    var disc = discountOf(q);
    var stale = isStaleQuote(q);
    if (disc != null) {
      var dline = el('div', { class: 'quote-discount' });
      if (stale) dline.append(el('span', { class: 'stale-discount', text: discountPhrase(disc) + ' when checked' }));
      else if (disc > 0) dline.append(el('span', { class: 'chip-deal', text: discountPhrase(disc) }));
      else dline.append(el('span', { class: 'above-normal', text: discountPhrase(disc) }));
      var sp = stale ? '' : savingPhrase(q);
      if (sp) dline.append(el('span', { class: 'saving-text', text: ', ' + sp }));
      main.append(dline);
    }

    if (total && total.basis === 'quoted' && isNum(q.normal_pp) && disc != null) {
      main.append(el('p', {
        class: 'quote-note',
        text: 'Discount compares ' + wholeMoney(fareForDiscount(q)) + ' per person (the five-seat quote ÷ 5) with normal ' + wholeMoney(q.normal_pp) + '.'
      }));
    }

    var hist = buildQuoteHistory(q);
    if (hist) main.append(hist);

    li.append(main);
    var u = safeHttps(q.source_url);
    if (u) li.append(extLink(u, 'Check this fare', 'quote-link'));
    if (q.observed_at) {
      li.append(el('div', {
        class: 'quote-observed' + (stale ? ' stale-note' : ''),
        text: stale ? staleNote(q) : 'Checked ' + fmtDayShort(q.observed_at)
      }));
    }
    return li;
  }

  function buildSeason(season) {
    var frag = el('div', {});
    var idx = season && season.index ? season.index : null;
    var hasAny = idx && ['Q1', 'Q2', 'Q3', 'Q4'].some(function (q) { return isNum(idx[q]); });
    if (!hasAny) {
      frag.append(el('p', { class: 'muted', text: 'Not enough price history yet for a seasonal pattern.' }));
      return frag;
    }
    var ul = el('ul', { class: 'season-bars' });
    ['Q1', 'Q2', 'Q3', 'Q4'].forEach(function (q) {
      var v = isNum(idx[q]) ? idx[q] : null;
      var li = el('li', {});
      li.append(el('span', { class: 'season-label', text: quarterRange(q) }));
      var track = el('span', { class: 'season-track' });
      if (v != null) {
        var pct = Math.max(0, Math.min(100, ((v - 70) / 60) * 100));
        var cls = 'season-fill';
        if (q === season.cheapest_quarter) cls += ' is-cheapest';
        if (q === season.priciest_quarter) cls += ' is-priciest';
        var fill = el('span', { class: cls });
        fill.style.width = pct + '%';
        track.append(fill);
      }
      li.append(track);
      var valCell = el('span', { class: 'season-valcell' });
      valCell.append(el('span', { class: 'season-val', text: v == null ? '—' : pctPhrase(v) }));
      var tag = '';
      if (q === season.cheapest_quarter && q === season.priciest_quarter) tag = 'only data';
      else if (q === season.cheapest_quarter) tag = 'cheapest';
      else if (q === season.priciest_quarter) tag = 'priciest';
      if (tag) valCell.append(el('span', { class: 'season-tag', text: tag }));
      li.append(valCell);
      ul.append(li);
    });
    frag.append(ul);
    var notes = [];
    if (season.cheapest_quarter) {
      var ci = idx[season.cheapest_quarter];
      notes.push('Cheapest quarter: ' + quarterRange(season.cheapest_quarter) + (isNum(ci) ? ' (' + pctPhrase(ci) + ')' : '') + '.');
    }
    if (season.priciest_quarter && season.priciest_quarter !== season.cheapest_quarter) {
      var pi = idx[season.priciest_quarter];
      notes.push('Priciest: ' + quarterRange(season.priciest_quarter) + (isNum(pi) ? ' (' + pctPhrase(pi) + ')' : '') + '.');
    }
    if (season.reliable === false) notes.push('Limited data: this route does not fly every quarter, so the pattern is less certain.');
    notes.push('Each quarter is compared with the route’s average fare over the last 12 published quarters (US DOT).');
    frag.append(el('p', { class: 'dot-note', text: notes.join(' ') }));
    return frag;
  }

  function buildDot(dot) {
    var frag = el('div', {});
    if (!dot || !isNum(dot.round_trip)) {
      frag.append(el('p', { class: 'muted', text: 'No average paid is published for this route. US DOT’s public tables cover US domestic routes only.' }));
      return frag;
    }
    frag.append(el('p', {},
      el('strong', { text: money(Math.round(dot.round_trip)) }),
      ' round trip' + (dot.period ? ' (' + dot.period + ')' : '') + '. Average paid by all travelers, including last-minute tickets, from the US DOT Consumer Airfare Report. It is context, not a discount benchmark.'
    ));
    if (dot.seasonal) {
      var parts = ['Q1', 'Q2', 'Q3', 'Q4'].filter(function (q) { return isNum(dot.seasonal[q]); })
        .map(function (q) { return quarterRange(q) + ' ' + pctPhrase(dot.seasonal[q]); });
      if (parts.length) frag.append(el('p', { class: 'dot-note', text: 'By season, compared with the route’s average: ' + parts.join(' · ') + '.' }));
    }
    var u = safeHttps(dot.source_url);
    if (u) frag.append(el('p', { class: 'dot-note' }, extLink(u, 'US DOT Consumer Airfare Report', 'check-link')));
    return frag;
  }

  function buildDetail(d) {
    var q = bestQuote(d);
    var wrap = el('div', { class: 'detail' });
    var head = el('div', { class: 'detail-head' });
    head.append(el('h3', { class: 'detail-title', text: d.city + ' (' + d.iata + ')' }));
    var bestUrl = q ? safeHttps(q.source_url) : null;
    if (bestUrl) head.append(extLink(bestUrl, 'Check this fare', 'check-link'));
    wrap.append(head);

    var grid = el('div', { class: 'detail-grid' });
    var left = el('div', { class: 'detail-col' });
    var right = el('div', { class: 'detail-col' });

    var quotesSec = el('section', { class: 'detail-section' });
    quotesSec.append(el('h4', { text: 'Quotes we checked' }));
    var allQuotes = Array.isArray(d.quotes) ? d.quotes : [];
    var quotes = liveQuotes(d);
    if (!quotes.length) {
      var hasContext = (d.season && d.season.cheapest_quarter) || (d.dot_average && isNum(d.dot_average.round_trip));
      var noQuoteMsg = allQuotes.length
        ? 'The trips checked for this destination have already departed. The next weekly check will price new dates.'
        : (d.nonstop === false
          ? 'No fare has been checked for this destination yet, and there is no nonstop flight from RDU on this route.'
          : 'No fare has been checked for this destination yet.' + (hasContext ? ' The season and average paid still help you pick when to go.' : ''));
      quotesSec.append(el('p', { class: 'muted', text: noQuoteMsg }));
    } else {
      var qul = el('ul', { class: 'quote-list' });
      var anyChart = false;
      quotes.forEach(function (qq) {
        if (quoteHistoryPoints(qq).length >= 2) anyChart = true;
        qul.append(buildQuoteItem(qq));
      });
      quotesSec.append(qul);
      if (!anyChart) {
        quotesSec.append(el('p', { class: 'muted quote-history-hint', text: 'Price history appears once a trip has been checked on 2 or more different days.' }));
      }
    }
    left.append(quotesSec);

    var airlines = Array.isArray(d.airlines) ? d.airlines : [];
    var airSec = el('section', { class: 'detail-section' });
    airSec.append(el('h4', { text: 'Airlines on this route' }));
    if (!airlines.length) {
      airSec.append(el('p', { class: 'muted', text: d.nonstop === false ? 'No nonstop airline from RDU on this route.' : 'No airline details yet.' }));
    } else {
      var aul = el('ul', { class: 'airline-list' });
      airlines.forEach(function (a) {
        var li = el('li', {});
        li.append(el('span', { class: 'airline-name', text: a.name || 'Airline' }));
        if (a.low_cost) li.append(el('span', { class: 'tag tag-lowcost', text: 'Low-cost' }));
        var st = airlineStatus(a);
        if (st) li.append(el('span', { class: 'airline-status', text: st }));
        if (a.note) li.append(el('span', { class: 'airline-note', text: a.note }));
        aul.append(li);
      });
      airSec.append(aul);
    }
    right.append(airSec);

    var seasonSec = el('section', { class: 'detail-section' });
    seasonSec.append(el('h4', { text: 'Price by season' }));
    seasonSec.append(buildSeason(d.season));
    right.append(seasonSec);

    var breeze = Array.isArray(d.breeze_from) ? d.breeze_from : [];
    var hasBreeze = airlines.some(function (a) { return /breeze/i.test(a.name || ''); });
    if (breeze.length || hasBreeze) {
      var bSec = el('section', { class: 'detail-section' });
      bSec.append(el('h4', { text: 'Breeze starting fares' }));
      bSec.append(el('p', { class: 'muted', text: 'One-way, per person, no bags included. These are “from” prices on Breeze’s route page, not round-trip fares for your dates.' }));
      if (breeze.length) {
        var bul = el('ul', { class: 'breeze-list' });
        breeze.forEach(function (b) {
          var li = el('li', {});
          li.append(el('span', { class: 'breeze-month', text: fmtMonth(b.month) }));
          li.append(el('span', { class: 'breeze-price', text: money(b.one_way_pp) + ' one-way' }));
          if (b.date) li.append(el('span', { class: 'breeze-seen', text: 'seen for ' + fmtDayShort(b.date) }));
          var u = safeHttps(b.source_url);
          if (u) li.append(extLink(u, 'Breeze page', 'check-link'));
          bul.append(li);
        });
        bSec.append(bul);
      } else {
        bSec.append(el('p', { class: 'muted', text: 'No Breeze starting fares are listed for this route.' }));
      }
      right.append(bSec);
    }

    var dotSec = el('section', { class: 'detail-section' });
    dotSec.append(el('h4', { text: 'Average paid' }));
    dotSec.append(buildDot(d.dot_average));
    right.append(dotSec);

    grid.append(left, right);
    wrap.append(grid);
    return wrap;
  }

  /* ---------- rows ---------- */

  function markButton(kind, d) {
    var set = kind === 'wish' ? wish : been;
    var pressed = set.has(d.iata);
    var label = kind === 'wish' ? 'Wish list' : 'Been there';
    var btn = el('button', {
      type: 'button',
      class: 'mark-btn ' + (kind === 'wish' ? 'star' : 'been'),
      'aria-pressed': pressed ? 'true' : 'false',
      'aria-label': (kind === 'wish' ? 'Wish list: ' : 'Been there: ') + d.city
    }, kind === 'wish' ? iconStar(pressed) : iconCheck(), el('span', { text: label }));
    btn.addEventListener('click', function () { onToggleMark(kind, d, btn); });
    return btn;
  }

  function buildRow(d) {
    var q = bestQuote(d);
    var total = q ? familyTotal(q) : null;
    var disc = q ? discountOf(q) : null;
    var perPerson = q ? perPersonOf(q) : null;
    var fam = q ? familyFlight(q) : null;
    var stale = q ? isStaleQuote(q) : false;

    var tr = el('tr', { class: 'dest-row', role: 'row', dataset: { iata: d.iata } });

    var destTh = el('th', { scope: 'row', role: 'rowheader', class: 'cell-dest' });
    destTh.append(el('div', { class: 'dest-name' }, d.city, el('span', { class: 'dest-code', text: d.iata })));
    var meta = [d.region, countryName(d.country)].filter(Boolean).join(', ');
    destTh.append(el('div', { class: 'dest-meta', text: meta }));
    if (d.nonstop === false) {
      destTh.append(el('div', { class: 'dest-tags' }, el('span', { class: 'tag tag-nonstop', text: 'No nonstop from RDU' })));
    }
    var marks = el('div', { class: 'dest-marks' });
    marks.append(markButton('wish', d), markButton('been', d));
    destTh.append(marks);
    tr.append(destTh);

    var totalTd = el('td', { class: 'cell-total', role: 'cell', dataset: { label: 'Total for five' } });
    if (q && total) {
      var totalText = total.basis === 'estimate' ? 'about ' + money(total.amount) : money(total.amount);
      totalTd.append(el('div', { class: 'price price-lead' }, totalText, ' ', el('span', { class: 'price-unit', text: 'for five' })));
      totalTd.append(el('div', { class: 'fare-meta', text: total.basis === 'estimate' ? 'estimate: ' + PARTY + ' × per-person fare' : 'quoted for five' }));
      var nt = normalTotal(q);
      if (nt != null) totalTd.append(el('div', { class: 'fare-meta normal-total', text: 'normal ' + money(nt) + ' for five' }));
      totalTd.append(el('div', { class: 'fare-meta', text: fmtRange(q.depart, q.return) }));
      totalTd.append(el('div', { class: 'fare-meta' }, el('span', { class: 'fare-airline', text: (fam && fam.airline) || 'Airline not listed' }), ' · ' + stopsText(fam ? fam.stops : null)));
      if (isNum(q.school_days_missed) && q.school_days_missed > 0) {
        totalTd.append(el('div', { class: 'fare-meta' }, el('span', { class: 'tag tag-missed', text: schoolDaysText(q.school_days_missed) })));
      }
      if (stale) totalTd.append(el('div', { class: 'fare-meta stale-note', text: staleNote(q) }));
    } else {
      totalTd.append(el('p', { class: 'no-fare', text: 'No fare checked yet' }));
    }
    tr.append(totalTd);

    var fareTd = el('td', { class: 'cell-fare', role: 'cell', dataset: { label: 'Fare per person' } });
    if (q && perPerson != null) {
      fareTd.append(el('div', { class: 'price price-second' }, wholeMoney(perPerson), ' ', el('span', { class: 'price-unit', text: 'per person' })));
      fareTd.append(el('div', { class: 'fare-meta', text: total && total.basis === 'quoted' ? 'five-seat quote ÷ 5' : 'one-seat fare' }));
    } else {
      fareTd.append(el('span', { class: 'cell-note', text: '—' }));
    }
    tr.append(fareTd);

    var scaleTd = el('td', { class: 'cell-scale', role: 'cell', dataset: { label: 'Price scale' } });
    scaleTd.append(buildScale(d, q));
    tr.append(scaleTd);

    var normalTd = el('td', { class: 'cell-normal', role: 'cell', dataset: { label: 'Normal fare' } });
    if (q && isNum(q.normal_pp) && q.normal_pp > 0) {
      normalTd.append(el('span', { class: 'normal-value', text: wholeMoney(q.normal_pp) }));
      normalTd.append(el('span', { class: 'cell-note', text: 'per person' }));
      var bl = basisLabel(q.normal_basis);
      if (bl) normalTd.append(el('span', { class: 'cell-note', text: bl }));
    } else {
      normalTd.append(el('span', { class: 'cell-note', text: 'Not enough price history yet' }));
    }
    tr.append(normalTd);

    var discTd = el('td', { class: 'cell-discount', role: 'cell', dataset: { label: 'Discount' } });
    if (disc != null) {
      if (stale) discTd.append(el('span', { class: 'stale-discount', text: discountPhrase(disc) + ' when checked' }));
      else if (disc > 0) discTd.append(el('span', { class: 'chip-deal', text: discountPhrase(disc) }));
      else discTd.append(el('span', { class: 'above-normal', text: discountPhrase(disc) }));
      var sp = stale ? '' : savingPhrase(q);
      if (sp) discTd.append(el('span', { class: 'cell-note saving-note', text: sp }));
    } else {
      discTd.append(el('span', { class: 'cell-note', text: '—' }));
    }
    tr.append(discTd);

    var seasonTd = el('td', { class: 'cell-season', role: 'cell', dataset: { label: 'Cheapest season' } });
    if (d.season && d.season.cheapest_quarter) {
      seasonTd.append(el('span', { class: 'season-value', text: quarterRange(d.season.cheapest_quarter) }));
      var idx = d.season.index && isNum(d.season.index[d.season.cheapest_quarter]) ? d.season.index[d.season.cheapest_quarter] : null;
      var seasonNote = d.season.reliable === false ? 'limited data' : (idx != null ? pctPhrase(idx) : 'cheapest quarter');
      seasonTd.append(el('span', { class: 'cell-note', text: seasonNote }));
    } else {
      seasonTd.append(el('span', { class: 'cell-note', text: 'Not enough history' }));
    }
    tr.append(seasonTd);

    var moreTd = el('td', { class: 'cell-more', role: 'cell' });
    var btn = el('button', {
      type: 'button',
      class: 'details-btn',
      'aria-expanded': 'false',
      'aria-controls': 'detail-' + d.iata
    }, el('span', { class: 'details-label', text: 'Details' }), iconChevron());
    moreTd.append(btn);
    tr.append(moreTd);

    var detailRow = el('tr', { class: 'detail-row', role: 'row', id: 'detail-' + d.iata, hidden: true });
    var detailTd = el('td', { colspan: '8', role: 'cell' });
    detailRow.append(detailTd);

    btn.addEventListener('click', function () { toggleDetail(d, btn, detailRow, detailTd); });

    return { tr: tr, detailRow: detailRow, btn: btn, detailTd: detailTd };
  }

  function openDetail(d, btn, detailRow, detailTd) {
    if (!detailTd.firstChild) {
      var cached = detailCache.get(d.iata);
      if (!cached) {
        cached = buildDetail(d);
        detailCache.set(d.iata, cached);
      }
      detailTd.append(cached);
    }
    detailRow.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    var lbl = btn.querySelector('.details-label');
    if (lbl) lbl.textContent = 'Hide';
    state.expanded.add(d.iata);
  }

  function closeDetail(d, btn, detailRow) {
    detailRow.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    var lbl = btn.querySelector('.details-label');
    if (lbl) lbl.textContent = 'Details';
    state.expanded.delete(d.iata);
  }

  function toggleDetail(d, btn, detailRow, detailTd) {
    if (btn.getAttribute('aria-expanded') === 'true') closeDetail(d, btn, detailRow);
    else openDetail(d, btn, detailRow, detailTd);
  }

  function onToggleMark(kind, d, btn) {
    var set = kind === 'wish' ? wish : been;
    var on = !set.has(d.iata);
    if (on) set.add(d.iata); else set.delete(d.iata);
    saveMarks();
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var oldIcon = btn.querySelector('svg');
    if (oldIcon) btn.replaceChild(kind === 'wish' ? iconStar(on) : iconCheck(), oldIcon);

    var hides = (kind === 'been' && state.hideBeen && on) || (kind === 'wish' && state.wishOnly && !on);
    if (hides) {
      render();
      resultCount.focus();
    } else {
      updateResultCount(getFilteredSorted().length);
    }
  }

  /* ---------- filtering, sorting, URL ---------- */

  function matches(d) {
    if (state.q && haystack(d).indexOf(norm(state.q)) === -1) return false;
    if (state.country && d.country !== state.country) return false;
    if (state.lowcost && !(d.airlines || []).some(function (a) { return a.low_cost; })) return false;
    if (state.airline && !(d.airlines || []).some(function (a) { return a.name === state.airline; })) return false;
    if (state.nonstop && d.nonstop !== true) return false;
    if (state.trip && (d.trip_types || []).indexOf(state.trip) === -1) return false;
    if (state.max !== '') {
      var t = totalOf(d);
      if (!t || t.amount > Number(state.max)) return false;
    }
    if (state.breaks && !liveQuotes(d).some(function (q) { return q.window === 'school_break'; })) return false;
    if (state.below) {
      var bq = bestQuote(d);
      var disc = discountOf(bq);
      if (disc == null || disc <= 0 || isStaleQuote(bq)) return false;
    }
    if (state.wishOnly && !wish.has(d.iata)) return false;
    if (state.hideBeen && been.has(d.iata)) return false;
    return true;
  }

  function comparator() {
    if (state.sort === 'city') {
      return function (a, b) { return a.city.localeCompare(b.city, 'en') || a.iata.localeCompare(b.iata); };
    }
    if (state.sort === 'total') {
      return function (a, b) {
        var sa = isStaleQuote(bestQuote(a)) ? 1 : 0, sb = isStaleQuote(bestQuote(b)) ? 1 : 0;
        if (sa !== sb) return sa - sb;
        var ta = totalOf(a), tb = totalOf(b);
        var va = ta ? ta.amount : Infinity, vb = tb ? tb.amount : Infinity;
        return (va - vb) || a.city.localeCompare(b.city, 'en');
      };
    }
    return function (a, b) {
      var sa = isStaleQuote(bestQuote(a)) ? 1 : 0, sb = isStaleQuote(bestQuote(b)) ? 1 : 0;
      if (sa !== sb) return sa - sb;
      var da = discOf(a), db = discOf(b);
      var va = da == null ? -Infinity : da, vb = db == null ? -Infinity : db;
      if (vb !== va) return vb - va;
      var ta = totalOf(a), tb = totalOf(b);
      var pa = ta ? ta.amount : Infinity, pb = tb ? tb.amount : Infinity;
      return (pa - pb) || a.city.localeCompare(b.city, 'en');
    };
  }

  function getFilteredSorted() {
    if (!data) return [];
    return data.destinations.filter(matches).sort(comparator());
  }

  function readURL() {
    var p = new URLSearchParams(window.location.search);
    state.q = p.get('q') || '';
    var c = (p.get('country') || '').toUpperCase();
    state.country = (c === 'US' || c === 'MX' || c === 'CA') ? c : '';
    state.lowcost = p.get('lowcost') === '1';
    state.airline = p.get('airline') || '';
    state.nonstop = p.get('nonstop') === '1';
    state.trip = p.get('trip') || '';
    var mx = p.get('max');
    state.max = (mx != null && mx !== '' && isFinite(Number(mx)) && Number(mx) >= 0) ? String(Number(mx)) : '';
    state.breaks = p.get('breaks') === '1';
    state.below = p.get('below') === '1';
    state.wishOnly = p.get('wish') === '1';
    state.hideBeen = p.get('hide') === '1';
    var s = p.get('sort');
    state.sort = (s === 'total' || s === 'city' || s === 'discount') ? s : 'discount';
  }

  function writeURL() {
    var p = new URLSearchParams();
    if (FIXTURE) p.set('fixture', '1');
    if (state.q) p.set('q', state.q);
    if (state.country) p.set('country', state.country);
    if (state.lowcost) p.set('lowcost', '1');
    if (state.airline) p.set('airline', state.airline);
    if (state.nonstop) p.set('nonstop', '1');
    if (state.trip) p.set('trip', state.trip);
    if (state.max !== '') p.set('max', state.max);
    if (state.breaks) p.set('breaks', '1');
    if (state.below) p.set('below', '1');
    if (state.wishOnly) p.set('wish', '1');
    if (state.hideBeen) p.set('hide', '1');
    if (state.sort !== 'discount') p.set('sort', state.sort);
    var qs = p.toString();
    var url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash;
    try {
      window.history.replaceState(null, '', url);
    } catch (e) { /* file:// or sandboxed history: URL state is best-effort */ }
  }

  function applyStateToControls() {
    qInput.value = state.q;
    sortSel.value = state.sort;
    airlineSel.value = state.airline;
    tripSel.value = state.trip;
    maxInput.value = state.max;
    var radios = document.querySelectorAll('input[name="country"]');
    Array.prototype.forEach.call(radios, function (r) { r.checked = r.value === state.country; });
    lowcostBox.checked = state.lowcost;
    nonstopBox.checked = state.nonstop;
    breaksBox.checked = state.breaks;
    belowBox.checked = state.below;
    wishBox.checked = state.wishOnly;
    hideBox.checked = state.hideBeen;
  }

  function activeFilterList() {
    var list = [];
    if (state.q) list.push({ key: 'q', label: 'Search: “' + state.q + '”' });
    if (state.country) list.push({ key: 'country', label: countryName(state.country) });
    if (state.lowcost) list.push({ key: 'lowcost', label: 'Low-cost airlines' });
    if (state.airline) list.push({ key: 'airline', label: 'Airline: ' + state.airline });
    if (state.nonstop) list.push({ key: 'nonstop', label: 'Nonstop only' });
    if (state.trip) list.push({ key: 'trip', label: 'Trip: ' + tripLabel(state.trip) });
    if (state.max !== '') list.push({ key: 'max', label: 'Max total ' + money(Number(state.max)) });
    if (state.breaks) list.push({ key: 'breaks', label: 'School breaks only' });
    if (state.below) list.push({ key: 'below', label: 'Below normal only' });
    if (state.wishOnly) list.push({ key: 'wish', label: 'Wish list only' });
    if (state.hideBeen) list.push({ key: 'hide', label: 'Hiding places we’ve been' });
    return list;
  }

  function removeFilter(key) {
    if (key === 'q') state.q = '';
    else if (key === 'country') state.country = '';
    else if (key === 'lowcost') state.lowcost = false;
    else if (key === 'airline') state.airline = '';
    else if (key === 'nonstop') state.nonstop = false;
    else if (key === 'trip') state.trip = '';
    else if (key === 'max') state.max = '';
    else if (key === 'breaks') state.breaks = false;
    else if (key === 'below') state.below = false;
    else if (key === 'wish') state.wishOnly = false;
    else if (key === 'hide') state.hideBeen = false;
    applyStateToControls();
    render();
  }

  function clearFilters() {
    state.q = '';
    state.country = '';
    state.lowcost = false;
    state.airline = '';
    state.nonstop = false;
    state.trip = '';
    state.max = '';
    state.breaks = false;
    state.below = false;
    state.wishOnly = false;
    state.hideBeen = false;
    state.sort = 'discount';
    applyStateToControls();
    render();
    qInput.focus();
  }

  /* ---------- rendering ---------- */

  function anyDiscounts() {
    return data ? data.destinations.some(function (d) {
      var q = bestQuote(d);
      return q != null && discountOf(q) != null && !isStaleQuote(q);
    }) : false;
  }

  function updateResultCount(shown) {
    var total = data ? data.destinations.length : 0;
    var filters = activeFilterList().length;
    var text = 'Showing ' + shown + ' of ' + total + ' destination' + (total === 1 ? '' : 's');
    if (filters) text += ' · ' + filters + ' filter' + (filters === 1 ? '' : 's') + ' on';
    if (shown > 0 && state.sort === 'discount' && !anyDiscounts()) text += ' · no discounts yet, so lowest total comes first';
    resultCount.textContent = text;
  }

  function updateFiltersToggle() {
    var count = activeFilterList().length;
    filtersCount.textContent = count ? String(count) : '';
    filtersCount.hidden = count === 0;
    filtersToggle.setAttribute('aria-label', count ? 'Filters, ' + count + ' active' : 'Filters');
  }

  function applyFilterPanel() {
    if (!mobileMq.matches) {
      filterPanel.hidden = false;
      filtersToggle.setAttribute('aria-expanded', 'true');
    } else {
      filterPanel.hidden = !filtersOpen;
      filtersToggle.setAttribute('aria-expanded', filtersOpen ? 'true' : 'false');
    }
  }

  function renderActiveFilters() {
    var list = activeFilterList();
    activeFiltersEl.replaceChildren();
    list.forEach(function (f) {
      var chip = el('span', { class: 'filter-chip' }, el('span', { text: f.label }));
      var x = el('button', { type: 'button', 'aria-label': 'Remove filter: ' + f.label, text: '×' });
      x.addEventListener('click', function () { removeFilter(f.key); });
      chip.append(x);
      activeFiltersEl.append(chip);
    });
    updateFiltersToggle();
  }

  function renderRows(list) {
    rowsEl.replaceChildren();
    rowRefs.clear();
    list.forEach(function (d) {
      var refs = buildRow(d);
      rowsEl.append(refs.tr, refs.detailRow);
      rowRefs.set(d.iata, refs);
      if (state.expanded.has(d.iata)) openDetail(d, refs.btn, refs.detailRow, refs.detailTd);
    });
  }

  function renderDeals(list) {
    var deals = list.filter(function (d) {
      var q = bestQuote(d);
      var v = discountOf(q);
      return v != null && v > 0 && !isStaleQuote(q);
    }).sort(function (a, b) {
      var da = discOf(a), db = discOf(b);
      if (db !== da) return db - da;
      var ta = totalOf(a), tb = totalOf(b);
      return ((ta ? ta.amount : Infinity) - (tb ? tb.amount : Infinity)) || a.city.localeCompare(b.city, 'en');
    }).slice(0, 5);
    if (!deals.length) {
      bestDeals.hidden = true;
      dealsList.replaceChildren();
      return;
    }
    bestDeals.hidden = false;
    dealsList.replaceChildren.apply(dealsList, deals.map(function (d) {
      var q = bestQuote(d);
      var total = familyTotal(q);
      var disc = discountOf(q);
      var li = el('li', { class: 'deal' });
      li.append(el('span', { class: 'deal-place' }, el('strong', { text: d.city }), ' ', el('span', { class: 'dest-code', text: d.iata })));
      li.append(el('span', { class: 'deal-dates', text: fmtRange(q.depart, q.return) }));
      li.append(el('span', { class: 'deal-total', text: (total.basis === 'estimate' ? 'about ' : '') + money(total.amount) + ' for five' }));
      li.append(el('span', { class: 'deal-saving' }, el('span', { class: 'chip-deal', text: discountPhrase(disc) }), ', ' + savingPhrase(q)));
      var school = isNum(q.school_days_missed) && q.school_days_missed > 0
        ? schoolDaysText(q.school_days_missed)
        : (q.window === 'school_break' ? 'No school missed' : 'Any dates');
      li.append(el('span', { class: 'deal-school', text: school }));
      return li;
    }));
  }

  function noSchoolTrips(list) {
    var trips = [];
    list.forEach(function (d) {
      liveQuotes(d).forEach(function (q) {
        if (q.window !== 'school_break' || q.school_days_missed !== 0) return;
        var disc = discountOf(q);
        if (disc == null || disc <= 0 || isStaleQuote(q)) return;
        trips.push({ d: d, q: q, disc: disc });
      });
    });
    trips.sort(function (a, b) {
      if (b.disc !== a.disc) return b.disc - a.disc;
      var ta = familyTotal(a.q), tb = familyTotal(b.q);
      return ((ta ? ta.amount : Infinity) - (tb ? tb.amount : Infinity)) || a.d.city.localeCompare(b.d.city, 'en');
    });
    return trips.slice(0, 5);
  }

  function renderNoSchoolDeals(list) {
    var trips = noSchoolTrips(list);
    if (!trips.length) {
      noSchoolDeals.hidden = true;
      noSchoolList.replaceChildren();
      return;
    }
    noSchoolDeals.hidden = false;
    noSchoolList.replaceChildren.apply(noSchoolList, trips.map(function (t) {
      var d = t.d, q = t.q;
      var total = familyTotal(q);
      var li = el('li', { class: 'deal' });
      li.append(el('span', { class: 'deal-place' }, el('strong', { text: d.city }), ' ', el('span', { class: 'dest-code', text: d.iata })));
      li.append(el('span', { class: 'deal-dates', text: fmtRange(q.depart, q.return) }));
      li.append(el('span', { class: 'deal-total', text: (total.basis === 'estimate' ? 'about ' : '') + money(total.amount) + ' for five' }));
      li.append(el('span', { class: 'deal-saving' }, el('span', { class: 'chip-deal', text: discountPhrase(t.disc) }), ', ' + savingPhrase(q)));
      li.append(el('span', { class: 'deal-school', text: 'No school missed' }));
      return li;
    }));
  }

  function render() {
    if (!data) return;
    var list = getFilteredSorted();
    renderRows(list);
    renderDeals(list);
    renderNoSchoolDeals(list);
    dealsRow.classList.toggle('deals-row-single', bestDeals.hidden || noSchoolDeals.hidden);
    updateResultCount(list.length);
    renderActiveFilters();
    var empty = list.length === 0;
    emptyState.hidden = !empty;
    boardWrap.hidden = empty;
    if (empty) {
      if (state.below && !anyDiscounts()) emptyDetail.textContent = 'No destination has a normal fare to compare yet, so nothing can be below normal. Clear this filter to see all destinations.';
      else if (state.q) emptyDetail.textContent = 'Nothing matches “' + state.q + '” with the current filters. Try a different search, widen the price limit, or clear a filter.';
      else emptyDetail.textContent = 'Try a different search, widen the price limit, or clear a filter.';
    }
    clearBtn.disabled = activeFilterList().length === 0;
    panelClearBtn.disabled = activeFilterList().length === 0;
    writeURL();
  }

  /* ---------- static sections ---------- */

  function notice(text, kind) {
    return el('p', { class: 'notice' + (kind === 'warn' ? ' notice-warn' : ''), text: text });
  }

  function renderStatus() {
    var fu = data.fares_updated_at;
    var fuValid = fu && !isNaN(Date.parse(fu));
    faresUpdatedEl.textContent = fuValid ? 'Fares last checked on ' + fmtDayLong(fu) + '.' : 'No fares have been checked yet.';

    noticesEl.replaceChildren();
    var status = data.fare_source_status;
    if (status === 'awaiting_key') {
      noticesEl.append(notice('Live fares are paused until the fare source key is added. Destinations are still listed with their seasons and any fares already checked.', 'info'));
    }
    if (status === 'partial') {
      noticesEl.append(notice('Some fare checks could not be completed this week. Destinations without a fare say “No fare checked yet”.', 'info'));
    }
    if (fuValid) {
      var ageDays = (Date.now() - Date.parse(fu)) / 86400000;
      if (ageDays > 10) {
        noticesEl.append(notice('These fares were last checked on ' + fmtDayLong(fu) + ', more than 10 days ago. Check the fare link before booking.', 'warn'));
      }
    } else if (status !== 'awaiting_key') {
      noticesEl.append(notice('No fares have been checked yet. Destinations are still listed with their normal fares and seasons.', 'info'));
    }
  }

  function feeInfo(v) {
    if (v == null) return { num: null, text: '—' };
    if (isNum(v)) return { num: v, text: v === 0 ? 'Free' : money(v) + ' each' };
    if (typeof v === 'string') {
      var s = v.trim();
      if (!s) return { num: null, text: '—' };
      if (/^free$/i.test(s)) return { num: 0, text: 'Free' };
      var m = /^\$?\s*(\d+(?:\.\d+)?)\s*(?:\/?\s*(?:per\s+)?(?:bag|person|direction|flight|each))?\.?$/i.exec(s);
      if (m) {
        var n = Number(m[1]);
        return { num: n, text: n === 0 ? 'Free' : money(n) + ' each' };
      }
      return { num: null, text: s };
    }
    if (typeof v === 'object') {
      if (isNum(v.amount)) return feeInfo(v.amount);
      if (isNum(v.usd)) return feeInfo(v.usd);
      if (isNum(v.price)) return feeInfo(v.price);
      if (isNum(v.min) && isNum(v.max)) return { num: null, text: money(v.min) + '–' + money(v.max) };
      return { num: null, text: '—' };
    }
    return { num: null, text: '—' };
  }

  function renderFees() {
    var fees = Array.isArray(data.airline_fees) ? data.airline_fees : [];
    if (!fees.length) {
      feesWrap.replaceChildren(el('p', { class: 'muted', text: 'No bag fee details yet.' }));
      return;
    }
    var table = el('table', { class: 'fees', role: 'table' },
      el('caption', { class: 'sr-only', text: 'Bag and seat fees by airline, with the cost for a family of five where the fee is a clear number' }),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' },
        el('th', { scope: 'col', role: 'columnheader', class: 'f-airline', text: 'Airline' }),
        el('th', { scope: 'col', role: 'columnheader', class: 'f-carry', text: 'Carry-on' }),
        el('th', { scope: 'col', role: 'columnheader', class: 'f-checked', text: 'Checked bag' }),
        el('th', { scope: 'col', role: 'columnheader', class: 'f-seat', text: 'Seat' }),
        el('th', { scope: 'col', role: 'columnheader', class: 'f-five', text: 'For five' }),
        el('th', { scope: 'col', role: 'columnheader', class: 'f-source', text: 'Source' })
      ))
    );
    var tbody = el('tbody', { role: 'rowgroup' });
    fees.forEach(function (f) {
      var carry = feeInfo(f.carry_on);
      var checked = feeInfo(f.checked_bag);
      var seat = feeInfo(f.seat);
      var tr = el('tr', { role: 'row' });

      var airTd = el('td', { class: 'f-airline', role: 'cell', dataset: { label: 'Airline' } });
      airTd.append(el('span', { class: 'fee-airline', text: f.airline || 'Airline' }));
      airTd.append(el('span', { class: 'fee-verified', text: f.verified ? 'Verified on airline site' : 'Not verified on airline site' }));
      tr.append(airTd);

      function feeCell(info, cls, label) {
        var td = el('td', { class: cls, role: 'cell', dataset: { label: label } });
        if (info.num != null) td.append(el('span', { class: 'fee-number', text: info.text }));
        else td.append(document.createTextNode(info.text));
        return td;
      }
      tr.append(feeCell(carry, 'f-carry', 'Carry-on'));
      tr.append(feeCell(checked, 'f-checked', 'Checked bag'));
      tr.append(feeCell(seat, 'f-seat', 'Seat'));

      var fiveTd = el('td', { class: 'f-five', role: 'cell', dataset: { label: 'For five' } });
      var parts = [];
      if (carry.num != null) parts.push(['Carry-on', carry.num]);
      if (checked.num != null) parts.push(['Checked bag', checked.num]);
      if (seat.num != null) parts.push(['Seat', seat.num]);
      if (parts.length) {
        parts.forEach(function (p) {
          fiveTd.append(el('span', { class: 'fee-five' }, p[0] + ' ' + (p[1] === 0 ? 'free' : money(p[1] * PARTY))));
        });
      } else {
        fiveTd.append(el('span', { class: 'muted', text: '—' }));
      }
      tr.append(fiveTd);

      var srcTd = el('td', { class: 'f-source', role: 'cell', dataset: { label: 'Source' } });
      var u = safeHttps(f.source_url);
      if (u) srcTd.append(extLink(u, 'Airline page', 'check-link'));
      else srcTd.append(el('span', { class: 'muted', text: '—' }));
      tr.append(srcTd);

      tbody.append(tr);
    });
    table.append(tbody);
    feesWrap.replaceChildren(table);
  }

  function renderBreaks() {
    var list = Array.isArray(data.school_breaks) ? data.school_breaks : [];
    if (!list.length) {
      breaksList.replaceChildren(el('li', { class: 'muted', text: 'No school break dates yet.' }));
      return;
    }
    breaksList.replaceChildren.apply(breaksList, list.map(function (b) {
      var days = daysBetween(b.start, b.end);
      return el('li', {},
        el('span', { class: 'break-name', text: b.name || 'School break' }),
        el('span', { class: 'break-dates', text: fmtRange(b.start, b.end) }),
        el('span', { class: 'break-days', text: days ? days + ' day' + (days === 1 ? '' : 's') : '' })
      );
    }));
  }

  function renderFooter() {
    footerSource.textContent = 'Fares are round trip, per person, taxes included, bags not included. Fares come from Google Flights results checked weekly; average paid comes from the US DOT Consumer Airfare Report.';
  }

  /* ---------- controls ---------- */

  function onControlChange() {
    if (!data) return;
    state.q = qInput.value.trim();
    state.sort = sortSel.value;
    state.airline = airlineSel.value;
    state.trip = tripSel.value;
    var mv = maxInput.value.trim();
    state.max = (mv !== '' && isFinite(Number(mv)) && Number(mv) >= 0) ? String(Number(mv)) : '';
    state.lowcost = lowcostBox.checked;
    state.nonstop = nonstopBox.checked;
    state.breaks = breaksBox.checked;
    state.below = belowBox.checked;
    state.wishOnly = wishBox.checked;
    state.hideBeen = hideBox.checked;
    var checkedRadio = document.querySelector('input[name="country"]:checked');
    state.country = checkedRadio ? checkedRadio.value : '';
    render();
  }

  function wireControls() {
    qInput.addEventListener('input', onControlChange);
    sortSel.addEventListener('change', onControlChange);
    airlineSel.addEventListener('change', onControlChange);
    tripSel.addEventListener('change', onControlChange);
    maxInput.addEventListener('input', onControlChange);
    [lowcostBox, nonstopBox, breaksBox, belowBox, wishBox, hideBox].forEach(function (box) {
      box.addEventListener('change', onControlChange);
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="country"]'), function (r) {
      r.addEventListener('change', onControlChange);
    });
    clearBtn.addEventListener('click', clearFilters);
    panelClearBtn.addEventListener('click', clearFilters);
    emptyClearBtn.addEventListener('click', clearFilters);
    filtersToggle.addEventListener('click', function () {
      filtersOpen = !filtersOpen;
      applyFilterPanel();
    });
    if (mobileMq.addEventListener) {
      mobileMq.addEventListener('change', function () {
        if (!mobileMq.matches) filtersOpen = false;
        applyFilterPanel();
      });
    } else if (mobileMq.addListener) {
      mobileMq.addListener(function () {
        if (!mobileMq.matches) filtersOpen = false;
        applyFilterPanel();
      });
    }
    $('retry-load').addEventListener('click', function () { window.location.reload(); });
    window.addEventListener('popstate', function () {
      if (!data) return;
      readURL();
      sanitizeState();
      applyStateToControls();
      render();
    });
  }

  function sanitizeState() {
    if (state.airline && !Array.prototype.some.call(airlineSel.options, function (o) { return o.value === state.airline; })) state.airline = '';
    if (state.trip && !Array.prototype.some.call(tripSel.options, function (o) { return o.value === state.trip; })) state.trip = '';
  }

  function populateSelects() {
    var airlines = new Set();
    var trips = new Set();
    data.destinations.forEach(function (d) {
      (d.airlines || []).forEach(function (a) { if (a && a.name) airlines.add(a.name); });
      (d.trip_types || []).forEach(function (t) { if (t) trips.add(t); });
    });
    airlineSel.replaceChildren.apply(airlineSel, [el('option', { value: '', text: 'Any airline' })].concat(
      Array.from(airlines).sort(function (a, b) { return a.localeCompare(b, 'en'); }).map(function (n) {
        return el('option', { value: n, text: n });
      })
    ));
    tripSel.replaceChildren.apply(tripSel, [el('option', { value: '', text: 'Any trip' })].concat(
      Array.from(trips).sort(function (a, b) { return tripLabel(a).localeCompare(tripLabel(b), 'en'); }).map(function (t) {
        return el('option', { value: t, text: tripLabel(t) });
      })
    ));
    sanitizeState();
  }

  /* ---------- boot ---------- */

  function showFixtureBanner() {
    fixtureBanner.hidden = false;
    fixtureBanner.textContent = 'Sample data — these fares are placeholders for checking the layout, not real prices. Loaded from dev/fixture.json.';
  }

  function showLoadError(err) {
    boardWrap.hidden = true;
    emptyState.hidden = true;
    loadError.hidden = false;
    resultCount.textContent = 'Fare data unavailable';
    faresUpdatedEl.textContent = 'Fare data unavailable';
    loadErrorText.textContent = FIXTURE
      ? 'The sample data file (dev/fixture.json) could not be loaded. Refresh to try again.'
      : 'The board reads its data from data.json on this site. Refresh to try again.';
    if (window.console && console.error) console.error('Failed to load fare data:', err);
  }

  function validateData(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.destinations)) {
      throw new Error('data.json is missing a destinations list');
    }
    d.destinations = d.destinations.filter(function (x) { return x && typeof x === 'object' && x.iata; });
    return d;
  }

  function boot(d) {
    data = validateData(d);
    PARTY = isNum(data.party_size) && data.party_size > 0 ? data.party_size : 5;
    detailCache.clear();
    populateSelects();
    applyStateToControls();
    applyFilterPanel();
    renderStatus();
    renderFees();
    renderBreaks();
    renderFooter();
    render();
  }

  function start() {
    if (FIXTURE) showFixtureBanner();
    loadMarks();
    readURL();
    wireControls();
    fetch(DATA_URL, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + DATA_URL);
        return res.json();
      })
      .then(function (d) { boot(d); })
      .catch(function (err) { showLoadError(err); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
