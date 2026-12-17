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

  /* Home LIVE line: #00d35a with gradient fill under it, dashed line at the start value, marks above the line. */
  function LineChart(canvas) { this.c = canvas; this.points = []; this.marks = []; this.start = null; this.p = 1; this.prevLast = null; this.seen = {}; this.alpha = {}; }
  LineChart.prototype.set = function (points, start, marks) {
    var self = this, old = this.points, oldLast = old.length ? old[old.length - 1] : null;
    var nl = points.length ? points[points.length - 1] : null;
    var grew = oldLast && nl && t(nl.ts) > t(oldLast.ts) && points.length >= old.length;
    this.points = points.slice(); this.start = start; this.marks = (marks || []).slice();
    var fresh = [];
    this.marks.forEach(function (m) { var k = m.ts + m.kind + m.mint; if (!self.seen[k]) { self.seen[k] = 1; self.alpha[k] = 0; fresh.push(k); } });
    if (fresh.length) anim(200, function (p) { fresh.forEach(function (k) { self.alpha[k] = p; }); self.draw(); });
    if (grew && old.length) {           // a new point slides in over 250ms
      this.prevLast = oldLast;
      anim(250, function (p) { self.p = p; self.draw(); }, function () { self.prevLast = null; self.p = 1; self.draw(); });
    } else { this.prevLast = null; this.p = 1; this.draw(); }
  };
  LineChart.prototype.draw = function () {
    var f = fit(this.c), ctx = f.ctx, w = f.w, h = f.h, pts = this.points, self = this;
    var top = 70, bot = h - 14, padX = 16;
    if (this.start == null && !pts.length) return;
    var vals = pts.map(function (p) { return p.value; }); if (this.start != null) vals.push(this.start);
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi - lo < 1e-9) { lo -= Math.max(1, Math.abs(lo) * 0.01); hi += Math.max(1, Math.abs(hi) * 0.01); }
    var pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    var x0 = pts.length ? t(pts[0].ts) : 0, x1 = pts.length ? t(pts[pts.length - 1].ts) : 1; if (x1 <= x0) x1 = x0 + 1;
    function X(ts) { return padX + (t(ts) - x0) / (x1 - x0) * (w - 2 * padX); }
    function Y(v) { return bot - (v - lo) / (hi - lo) * (bot - top); }
    // dashed start line
    if (this.start != null) {
      ctx.save(); ctx.setLineDash([4, 5]); ctx.strokeStyle = C.ter; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, Y(this.start)); ctx.lineTo(w, Y(this.start)); ctx.stroke(); ctx.restore();
    }
    if (!pts.length) return;
    var xy = pts.map(function (p) { return [X(p.ts), Y(p.value)]; });
    if (this.prevLast && this.p < 1 && xy.length > 1) {   // slide the newest point in
      var a = xy[xy.length - 2], b = xy[xy.length - 1];
      xy[xy.length - 1] = [a[0] + (b[0] - a[0]) * this.p, a[1] + (b[1] - a[1]) * this.p];
    }
    if (xy.length === 1) xy.push([w - padX, xy[0][1]]);
    var g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, "rgba(0,211,90,0.28)"); g.addColorStop(1, "rgba(0,211,90,0)");
    ctx.beginPath(); ctx.moveTo(xy[0][0], bot);
    xy.forEach(function (q) { ctx.lineTo(q[0], q[1]); }); ctx.lineTo(xy[xy.length - 1][0], bot); ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); xy.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.strokeStyle = C.green; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
    var lp = xy[xy.length - 1]; ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(lp[0], lp[1], 4, 0, Math.PI * 2); ctx.fill();
    // marks above the line; never overlap - a later mark moves up a row
    var placed = [], marks = this.marks.slice().sort(function (m, n) { return t(m.ts) - t(n.ts); });
    var colors = { blue: C.blue, green: C.green, red: C.red };
    ctx.font = "600 13px " + TEXT;
    marks.forEach(function (m) {
      var k = m.ts + m.kind + m.mint, al = self.alpha[k] == null ? 1 : self.alpha[k];
      var mx = Math.min(Math.max(X(m.ts), padX), w - padX), my = lineY(pts, m.ts, X, Y);
      var tw = ctx.measureText(m.label).width + 16, bx = Math.min(Math.max(mx - tw / 2, 4), w - tw - 4);
      var row = 0, by;
      for (;;) {
        by = Math.min(my, bot) - 22 - row * 28;
        var hit = placed.some(function (p) { return bx < p.x + p.w + 4 && p.x < bx + tw + 4 && by - 12 < p.y + p.h && p.y < by + 12; });
        if (!hit) break; row++;
      }
      if (by < 14) by = 14 + row * 0;
      ctx.save(); ctx.globalAlpha = al; ctx.strokeStyle = colors[m.color] || C.sec; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(mx, by + 12); ctx.lineTo(mx, my); ctx.stroke();
      ctx.fillStyle = colors[m.color] || C.sec; ctx.beginPath(); ctx.arc(mx, my, 3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      placed.push(pillText(ctx, m.label, bx + tw / 2, by, colors[m.color] || C.sec, al));
    });
  };
  function lineY(pts, ts, X, Y) {
    var tt = t(ts), best = pts[0];
    for (var i = 0; i < pts.length; i++) { if (t(pts[i].ts) <= tt) best = pts[i]; }
    return Y(best.value);
  }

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
