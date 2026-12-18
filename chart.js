/* chart.js - every chart on canvas, devicePixelRatio aware: Home line, Coin candles, score ring. */
(function () {
  "use strict";
  var C = { green: "#00d35a", red: "#ff453a", orange: "#ff9f0a", blue: "#0a84ff", cyan: "#64d2ff", yellow: "#ffd60a",
    ter: "rgba(235,235,245,0.3)", sec: "rgba(235,235,245,0.6)", sep: "rgba(84,84,88,0.55)", card2: "#2c2c2e" };
  var TEXT = '-apple-system,"SF Pro Text",BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif';
  function reduced() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function fit(canvas) {
    var dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    var ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }
  function t(ts) { return typeof ts === "number" ? ts : Date.parse(ts.length === 16 ? ts + ":00Z" : ts); }
  function anim(ms, step, done) {
    if (reduced() || ms <= 0) { step(1); if (done) done(); return; }
    var t0 = performance.now();
    function f(now) { var p = Math.min(1, (now - t0) / ms); step(p); if (p < 1) requestAnimationFrame(f); else if (done) done(); }
    requestAnimationFrame(f);
  }
  function pillText(ctx, text, x, y, color, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.font = "600 13px " + TEXT;
    var w = ctx.measureText(text).width + 16, h = 24, rx = x - w / 2;
    ctx.fillStyle = "#1c1c1e"; roundRect(ctx, rx, y - h / 2, w, h, 12); ctx.fill();
    ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, x, y + 0.5);
    ctx.restore(); return { x: rx, y: y - h / 2, w: w, h: h };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* Home balance line (GB-8): clean curve, dashed baseline at the starting stack, sparse axis labels
     (right-side $ labels + up to 4 ET time labels), small non-overlapping trade dots, touch/pointer scrub. */
  function etTime(ms, withDay) {
    var o = { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" };
    if (withDay) { o.month = "short"; o.day = "numeric"; }
    try { return new Date(ms).toLocaleString("en-US", o); } catch (e) { return new Date(ms).toLocaleString("en-US"); }
  }
  function etDayKey(ms) { try { return new Date(ms).toLocaleDateString("en-US", { timeZone: "America/New_York" }); } catch (e) { return ""; } }
  function fmtMoney(v) { var s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < 0 ? "-$" : "$") + s; }
  function fmtSigned(v) { var s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < 0 ? "-$" : v > 0 ? "+$" : "$") + s; }
  function cleanPoints(points) {
    var out = [];
    (points || []).forEach(function (p) {
      if (!p || p.value == null || isNaN(p.value)) return;
      var ms = t(p.ts); if (isNaN(ms)) return;
      out.push({ ts: p.ts, ms: ms, value: Number(p.value) });
    });
    out.sort(function (a, b) { return a.ms - b.ms; });
    var dedup = [];
    out.forEach(function (p) { if (dedup.length && dedup[dedup.length - 1].ms === p.ms) dedup[dedup.length - 1] = p; else dedup.push(p); });
    return dedup;
  }
  function downsample(pts, maxN) {
    if (pts.length <= maxN) return pts.slice();
    var out = [pts[0]], n = pts.length, buckets = Math.floor((maxN - 2) / 2);
    for (var b = 0; b < buckets; b++) {
      var s = 1 + Math.floor(b * (n - 2) / buckets), e = 1 + Math.floor((b + 1) * (n - 2) / buckets);
      if (e <= s) continue;
      var lo = s, hi = s;
      for (var i = s; i < e; i++) { if (pts[i].value < pts[lo].value) lo = i; if (pts[i].value > pts[hi].value) hi = i; }
      var a = Math.min(lo, hi), z = Math.max(lo, hi);
      out.push(pts[a]); if (z !== a) out.push(pts[z]);
    }
    out.push(pts[n - 1]);
    return out;
  }
  function niceStep(range, target) {
    var raw = range / Math.max(1, target), mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * mag;
  }
  function shortMoney(v) { return fmtMoney(v).replace(/\.00$/, ""); }
  function LineChart(canvas) {
    this.c = canvas; this.points = []; this.raw = []; this.marks = []; this.start = null; this.scrub = null;
    this.geom = null;
  }
  LineChart.prototype.set = function (points, start, marks) {
    this.raw = cleanPoints(points);
    this.points = downsample(this.raw, 160);
    this.start = start == null || isNaN(start) ? null : Number(start);
    this.marks = (marks || []).slice();
    this.draw();
  };
  LineChart.prototype.valueAt = function (ms) {
    var pts = this.raw, best = pts[0];
    for (var i = 0; i < pts.length; i++) { if (pts[i].ms <= ms) best = pts[i]; else break; }
    return best;
  };
  LineChart.prototype.setScrub = function (clientX) {
    var g = this.geom; if (!g || !this.raw.length) return null;
    var r = this.c.getBoundingClientRect(), x = clientX - r.left;
    var ms = g.x0 + (x - g.left) / (g.right - g.left) * (g.x1 - g.x0);
    var best = this.raw[0], bd = Infinity;
    this.raw.forEach(function (p) { var d = Math.abs(p.ms - ms); if (d < bd) { bd = d; best = p; } });
    this.scrub = best; this.draw();
    return best;
  };
  LineChart.prototype.clearScrub = function () { if (this.scrub) { this.scrub = null; this.draw(); } };
  LineChart.prototype.draw = function () {
    var f = fit(this.c), ctx = f.ctx, w = f.w, h = f.h, pts = this.points, self = this;
    if (this.start == null && !pts.length) return;
    var left = 14, right = w - 58, top = 14, bot = h - 26;
    var vals = pts.map(function (p) { return p.value; }); if (this.start != null) vals.push(this.start);
    var dlo = Math.min.apply(null, vals), dhi = Math.max.apply(null, vals);
    if (dhi - dlo < 1e-9) { dlo -= Math.max(1, Math.abs(dlo) * 0.01); dhi += Math.max(1, Math.abs(dhi) * 0.01); }
    var pad = (dhi - dlo) * 0.14, lo = dlo - pad, hi = dhi + pad;
    var x0 = pts.length ? pts[0].ms : 0, x1 = pts.length ? pts[pts.length - 1].ms : 1;
    this.marks.forEach(function (m) { var mm = t(m.ts); if (!isNaN(mm) && pts.length && mm > x1) x1 = mm; });
    if (x1 <= x0) x1 = x0 + 1;
    function X(ms) { return left + (ms - x0) / (x1 - x0) * (right - left); }
    function Y(v) { return bot - (v - lo) / (hi - lo) * (bot - top); }
    this.geom = { left: left, right: right, x0: x0, x1: x1 };

    var baseY = this.start != null ? Y(this.start) : null;
    var step = niceStep(hi - lo, 3), ticks = [], v;
    for (v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(v);
    if (ticks.length > 3) { step = niceStep(hi - lo, 2); ticks = []; for (v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(v); }
    if (ticks.length > 3) ticks = [ticks[0], ticks[ticks.length - 1]];
    ctx.font = "500 11px " + TEXT; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ticks.forEach(function (tv) {
      var y = Y(tv);
      ctx.strokeStyle = "rgba(84,84,88,0.28)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      if (baseY != null && Math.abs(y - baseY) < 13) return;
      ctx.fillStyle = C.ter; ctx.fillText(shortMoney(tv), right + 6, y);
    });
    if (this.start != null) {
      ctx.save(); ctx.setLineDash([4, 5]); ctx.strokeStyle = "rgba(235,235,245,0.45)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, baseY); ctx.lineTo(right, baseY); ctx.stroke(); ctx.restore();
      ctx.fillStyle = C.sec; ctx.font = "600 11px " + TEXT;
      ctx.fillText(shortMoney(this.start), right + 6, Math.min(Math.max(baseY, top), bot));
    }
    var multiDay = pts.length ? etDayKey(x0) !== etDayKey(x1) : false;
    if (pts.length) {
      var n = multiDay ? 3 : 4;
      ctx.font = "500 11px " + TEXT; ctx.fillStyle = C.ter; ctx.textBaseline = "top"; ctx.textAlign = "left";
      var placedX = [];
      for (var k = 0; k < n; k++) {
        var ms = x0 + (x1 - x0) * k / (n - 1), x = X(ms);
        var lab = etTime(ms, multiDay);
        var tw = ctx.measureText(lab).width;
        var lx = Math.min(Math.max(x - tw / 2, 2), w - tw - 2);
        if (placedX.some(function (p) { return lx < p[1] + 12 && p[0] < lx + tw + 12; })) continue;
        placedX.push([lx, lx + tw]);
        ctx.fillText(lab, lx, bot + 9);
      }
    }
    if (!pts.length) return;

    var last = pts[pts.length - 1];
    var ref = this.start != null ? this.start : pts[0].value;
    var up = last.value >= ref, col = up ? C.green : C.red;
    var xy = pts.map(function (p) { return [X(p.ms), Y(p.value)]; });
    if (xy.length === 1) xy.push([right, xy[0][1]]);

    function areaPath() {
      var b = baseY != null ? baseY : bot;
      ctx.beginPath(); ctx.moveTo(xy[0][0], b);
      xy.forEach(function (q) { ctx.lineTo(q[0], q[1]); });
      ctx.lineTo(xy[xy.length - 1][0], b); ctx.closePath();
    }
    if (baseY != null) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, baseY); ctx.clip(); areaPath();
      var g1 = ctx.createLinearGradient(0, top, 0, Math.max(baseY, top + 1)); g1.addColorStop(0, "rgba(0,211,90,0.26)"); g1.addColorStop(1, "rgba(0,211,90,0.02)");
      ctx.fillStyle = g1; ctx.fill(); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(0, baseY, w, h - baseY); ctx.clip(); areaPath();
      var g2 = ctx.createLinearGradient(0, baseY, 0, Math.max(bot, baseY + 1)); g2.addColorStop(0, "rgba(255,69,58,0.02)"); g2.addColorStop(1, "rgba(255,69,58,0.26)");
      ctx.fillStyle = g2; ctx.fill(); ctx.restore();
    } else {
      areaPath(); ctx.fillStyle = up ? "rgba(0,211,90,0.14)" : "rgba(255,69,58,0.14)"; ctx.fill();
    }
    function linePath() { ctx.beginPath(); xy.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); }
    ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
    if (baseY != null) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, baseY + 0.5); ctx.clip(); linePath(); ctx.strokeStyle = C.green; ctx.stroke(); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(0, baseY - 0.5, w, h); ctx.clip(); linePath(); ctx.strokeStyle = C.red; ctx.stroke(); ctx.restore();
    } else { linePath(); ctx.strokeStyle = col; ctx.stroke(); }

    var colors = { bought: C.blue, sold: C.green, stopped: C.red };
    var order = { stopped: 0, sold: 0, bought: 1 };
    var ms0 = pts[0].ms;
    var marks = this.marks.filter(function (m) { var mm = t(m.ts); return !isNaN(mm) && mm >= ms0 - 60e3; })
      .sort(function (a, b) { return (order[a.kind] || 0) - (order[b.kind] || 0) || t(a.ts) - t(b.ts); });
    var dots = [];
    marks.forEach(function (m) {
      var mm = Math.max(t(m.ts), ms0), p = self.valueAt(mm); if (!p) return;
      var dx = Math.min(X(mm), right + 4), dy = Y(p.value);
      if (dots.some(function (d) { return Math.abs(d.x - dx) < 9 && Math.abs(d.y - dy) < 9; })) return;
      dots.push({ x: dx, y: dy, kind: m.kind, exit: m.kind !== "bought" });
    });
    dots.forEach(function (d) {
      ctx.beginPath(); ctx.arc(d.x, d.y, d.exit ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = colors[d.kind] || C.sec; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = "#000"; ctx.stroke();
    });

    var lp = xy[xy.length - 1];
    ctx.fillStyle = baseY != null ? (lp[1] <= baseY + 0.5 ? C.green : C.red) : col;
    ctx.beginPath(); ctx.arc(lp[0], lp[1], 4, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();

    if (this.scrub) {
      var sp = this.scrub, sx = X(sp.ms), sy = Y(sp.value);
      ctx.save(); ctx.strokeStyle = "rgba(235,235,245,0.5)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, top - 4); ctx.lineTo(sx, bot); ctx.stroke(); ctx.restore();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();
      var diff = this.start != null ? sp.value - this.start : sp.value - pts[0].value;
      var pctd = this.start ? diff / this.start * 100 : null;
      var l1 = fmtMoney(sp.value), l2 = fmtSigned(diff) + (pctd == null ? "" : " (" + (pctd >= 0 ? "+" : "") + pctd.toFixed(2) + "%)");
      var l3 = etTime(sp.ms, multiDay) + " ET";
      ctx.font = "700 13px " + TEXT; var w1 = ctx.measureText(l1).width;
      ctx.font = "600 12px " + TEXT; var w2 = ctx.measureText(l2).width;
      ctx.font = "500 11px " + TEXT; var w3 = ctx.measureText(l3).width;
      var bw = Math.max(w1, w2, w3) + 18, bh = 54;
      var bx = Math.min(Math.max(sx - bw / 2, 2), w - bw - 2), by = 2;
      ctx.fillStyle = "rgba(44,44,46,0.97)"; roundRect(ctx, bx, by, bw, bh, 10); ctx.fill();
      ctx.textAlign = "left"; ctx.textBaseline = "top";
      ctx.fillStyle = "#fff"; ctx.font = "700 13px " + TEXT; ctx.fillText(l1, bx + 9, by + 6);
      ctx.fillStyle = diff >= 0 ? C.green : C.red; ctx.font = "600 12px " + TEXT; ctx.fillText(l2, bx + 9, by + 22);
      ctx.fillStyle = C.sec; ctx.font = "500 11px " + TEXT; ctx.fillText(l3, bx + 9, by + 38);
    }
  };

  /* Coin: live 1-minute candles + volume bars; orange #ff9f0a dashed "Risk trailing stop" line at the current exit line. */
  function drawCandles(canvas, candles, exitLine) {
    var f = fit(canvas), ctx = f.ctx, w = f.w, h = f.h;
    if (!candles || !candles.length) return;
    var cs = candles.slice(-60), volH = 44, top = 12, bot = h - volH - 10, padL = 12, padR = 12;
    var lo = Infinity, hi = -Infinity, vmax = 0;
    cs.forEach(function (c) { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); vmax = Math.max(vmax, c.v || 0); });
    if (exitLine) { lo = Math.min(lo, exitLine); hi = Math.max(hi, exitLine); }
    if (hi - lo <= 0) { hi = hi * 1.01 || 1; lo = lo * 0.99; }
    var pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    var step = (w - padL - padR) / Math.max(cs.length, 20), bw = Math.max(2, step * 0.62);
    function Y(v) { return bot - (v - lo) / (hi - lo) * (bot - top); }
    cs.forEach(function (c, i) {
      var x = w - padR - step * (cs.length - i) + step / 2, up = c.c >= c.o, col = up ? C.green : C.red;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, Y(c.h)); ctx.lineTo(x, Y(c.l)); ctx.stroke();
      var y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
      if (vmax > 0) { var vh = (c.v || 0) / vmax * volH; ctx.globalAlpha = 0.45; ctx.fillRect(x - bw / 2, h - vh, bw, vh); ctx.globalAlpha = 1; }
    });
    if (exitLine) {
      var y = Y(exitLine);
      ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = C.orange; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.restore();
      ctx.font = "600 12px " + TEXT; ctx.fillStyle = C.orange; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
      ctx.fillText("Risk trailing stop", padL, y - 4);
    }
  }

  /* Analyst score ring 0-100, green from 70 (analyst.min_score). */
  function drawRing(canvas, score, greenFrom) {
    var f = fit(canvas), ctx = f.ctx, w = f.w, h = f.h, r = Math.min(w, h) / 2 - 8, cx = w / 2, cy = h / 2;
    ctx.lineWidth = 10; ctx.lineCap = "round";
    ctx.strokeStyle = C.card2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    if (score != null) {
      ctx.strokeStyle = score >= (greenFrom == null ? 70 : greenFrom) ? C.green : C.yellow;
      ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(100, score)) / 100); ctx.stroke();
    }
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "700 " + Math.round(r * 0.62) + 'px -apple-system,"SF Pro Display",BlinkMacSystemFont,sans-serif';
    ctx.fillText(score == null ? "-" : String(Math.round(score)), cx, cy + 1);
  }

  window.DeskCharts = { LineChart: LineChart, drawCandles: drawCandles, drawRing: drawRing, reduced: reduced, anim: anim };
})();
