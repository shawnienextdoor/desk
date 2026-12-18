/* app.js - STEP 8 THE APP (iPhone), plan B.
   Static on GitHub Pages; polls the Supabase JSON files every 15s (no SSE, no web push).
   The data path arrives once through the URL fragment ({URL}#d={DATA_PATH}), is kept in localStorage and
   the fragment is wiped from the address bar. Nothing secret lives in this file.
   Every FOMO link is the exact string from the JSON (built by links.py); this app never builds a FOMO URL. */
(function () {
  "use strict";
  var BASE = "https://zrqscyuuwjcthblfafuw.supabase.co/storage/v1/object/public/desk/d/";
  var LS_D = "desk.d", LS_SEEN = "desk.seenPush", LS_RANGE = "desk.range";
  var AGENTS = ["scanner", "auditor", "analyst", "executor", "risk"];
  var ACOL = { scanner: "#64d2ff", auditor: "#0a84ff", analyst: "#ffd60a", executor: "#00d35a", risk: "#ff6b9a" };
  var ANAME = { scanner: "Scanner", auditor: "Auditor", analyst: "Analyst", executor: "Executor", risk: "Risk" };
  var RANGES = ["LIVE", "1H", "4H", "1D", "1W", "ALL"];
  var Ch = window.DeskCharts;

  /* ---------- fragment -> localStorage, then wipe it from the URL ---------- */
  (function () {
    var h = location.hash.replace(/^#/, "");
    if (!h) return;
    var q = new URLSearchParams(h), d = q.get("d");
    if (d) { try { localStorage.setItem(LS_D, d); } catch (e) {} }
    if (d || q.get("t")) history.replaceState(null, "", location.pathname + location.search);
  })();
  function dp() { try { return localStorage.getItem(LS_D) || ""; } catch (e) { return ""; } }

  /* ---------- helpers ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return typeof u === "string" && /^https:\/\//.test(u) ? u : null; }
  function ext(u, cls, inner) { var s = safeUrl(u); return s ? '<a class="' + (cls || "") + '" href="' + esc(s) + '" target="_blank" rel="noopener">' + inner + "</a>" : '<span class="' + (cls || "") + '">' + inner + "</span>"; }
  function tms(ts) { if (ts == null) return NaN; if (typeof ts === "number") return ts; return Date.parse(ts.length === 16 ? ts + ":00Z" : ts); }
  function hm(ts) { var d = new Date(tms(ts)); return isNaN(d) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
  function hms(ts) { var d = new Date(tms(ts)); return isNaN(d) ? "never" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }); }
  function money(v) { if (v == null || isNaN(v)) return "n/a"; var s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < 0 ? "-$" : "$") + s; }
  function price(v) {
    if (v == null || isNaN(v)) return "n/a";
    if (v >= 1) return money(v);
    var dec = Math.min(12, Math.max(2, -Math.floor(Math.log10(v)) + 3));
    return "$" + v.toFixed(dec);
  }
  function compact(v) {
    if (v == null || v === "" || isNaN(v)) return "n/a";
    var a = Math.abs(v);
    if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return money(v);
  }
  function pct(v) { if (v == null || isNaN(v)) return "n/a"; return (v >= 0 ? "+" : "") + v.toFixed(2) + "%"; }
  function age(ts) {
    var m = (Date.now() - tms(ts)) / 60000; if (isNaN(m)) return "";
    if (m < 60) return Math.max(0, Math.round(m)) + "m old";
    if (m < 2880) return Math.round(m / 60) + "h old";
    return Math.round(m / 1440) + "d old";
  }
  function dur(s) { if (s == null) return "n/a"; s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + "h " + m + "m" : m + "m"; }
  function localSub(row) { return String(row.subtitle || "").replace(/\d{1,2}:\d{2} UTC$/, hm(row.ts)); }
  function toast(msg) { var t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 1800); }
  function sk(h, w, extra) { return '<div class="sk" style="height:' + h + "px;" + (w ? "width:" + w + ";" : "") + (extra || "") + '"></div>'; }
  var ICON = {
    search: '<svg class="icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    bell: '<svg class="icon" viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    lock: '<svg class="icon" style="width:16px;height:16px" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'
  };

  /* ---------- data + polling ---------- */
  var D = { state: null, chart: null, activity: null, coins: null, pushes: null, account: null, settings: null, decisions: {}, coin: {}, audit: {}, more: [], nextBefore: undefined };
  var NET = { offline: false, retryAt: 0, lastGood: null, timer: null, inflight: false };
  function pollS() { return (D.state && D.state.pollS) || 5; }
  function get(name) {
    var url = BASE + encodeURIComponent(dp()) + "/" + name + "?cb=" + Date.now();
    return fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
      if (!r.ok) { var e = new Error("http " + r.status); e.missing = r.status === 400 || r.status === 404; throw e; }
      return r.json();
    });
  }
  function cycle() {
    clearTimeout(NET.timer);
    if (!dp()) { NET.offline = true; NET.retryAt = Date.now() + pollS() * 1000; render(); NET.timer = setTimeout(cycle, pollS() * 1000); return; }
    if (NET.inflight) return; NET.inflight = true;
    var jobs = [["state", "state.json"], ["chart", "chart.json"], ["activity", "activity.json"], ["pushes", "pushes.json"], ["coins", "coins.json"], ["account", "account.json"]];
    if (route.tab === "account" || route.tab === "agents") jobs.push(["settings", "settings.json"]);
    if (route.tab === "agents") AGENTS.forEach(function (a) { jobs.push(["dec:" + a, "decisions/" + a + ".json"]); });
    if (route.view === "coin") jobs.push(["coin:" + route.mint, "coin/" + route.mint + ".json"]);
    var am = auditMint(); if (route.view === "audit" && am) jobs.push(["audit:" + am, "audit/" + am + ".json"]);
    Promise.all(jobs.map(function (j) { return get(j[1]).then(function (v) { return [j[0], v, null]; }, function (e) { return [j[0], null, e]; }); })).then(function (res) {
      var stateOk = false;
      res.forEach(function (r) {
        var k = r[0], v = r[1], e = r[2];
        if (k.indexOf("dec:") === 0) { if (v) D.decisions[k.slice(4)] = v; return; }
        if (k.indexOf("coin:") === 0) { D.coin[k.slice(5)] = v || (e && e.missing ? { missing: true } : D.coin[k.slice(5)]); return; }
        if (k.indexOf("audit:") === 0) { D.audit[k.slice(6)] = v || (e && e.missing ? { missing: true } : D.audit[k.slice(6)]); return; }
        if (v) { D[k] = v; if (k === "state") stateOk = true; }   // keep the last good numbers on screen
      });
      var stale = D.state && (Date.now() - tms(D.state.generatedAt)) > Math.max(30, pollS() * 5) * 1000;
      NET.offline = !stateOk || !!stale;
      if (D.state) NET.lastGood = D.state.generatedAt;
      NET.retryAt = Date.now() + pollS() * 1000;
      NET.inflight = false; render();
      NET.timer = setTimeout(cycle, pollS() * 1000);
    });
  }
  setInterval(function () {   // countdown in the error row
    var n = Math.max(0, Math.ceil((NET.retryAt - Date.now()) / 1000));
    Array.prototype.forEach.call(document.querySelectorAll(".errrow .n"), function (el) { el.textContent = n; });
  }, 1000);
  function errRow() {
    if (!NET.offline) return "";
    var n = Math.max(0, Math.ceil((NET.retryAt - Date.now()) / 1000));
    var msg = dp() ? "" : '<div class="small" style="color:var(--sec);margin-top:4px">Open your private desk link once on this iPhone.</div>';
    return '<div class="errrow" role="status">Desk offline · retrying in <span class="n">' + n + "</span>s · last update " + esc(NET.lastGood ? hms(NET.lastGood) : "never") + msg + "</div>";
  }

  /* ---------- routing: tabs + pushed screens (Coin, Auditor) ---------- */
  var route = { tab: "home" };
  function go(r, replace) {
    route = r;
    if (replace) history.replaceState({ r: r }, ""); else history.pushState({ r: r }, "");
    window.scrollTo(0, 0); render(); cycle();
  }
  window.addEventListener("popstate", function (e) { route = (e.state && e.state.r) || { tab: "home" }; render(); cycle(); });
  history.replaceState({ r: route }, "");
  function curTab() { return route.view ? route.from || "home" : route.tab; }

  /* ---------- odometer: each changed digit rolls 600ms ease-out, 30ms stagger right to left ---------- */
  function odo(el, text) {
    var chars = text.split(""), shape = chars.map(function (c) { return /\d/.test(c) ? "d" : c; }).join("");
    var fresh = el._shape !== shape;
    if (fresh) {
      el.innerHTML = chars.map(function (c) {
        if (!/\d/.test(c)) return '<span class="static">' + esc(c) + "</span>";
        var col = ""; for (var i = 0; i < 10; i++) col += "<span>" + i + "</span>";
        return '<span class="odo"><span class="col">' + col + "</span></span>";
      }).join("");
      el._shape = shape;
    }
    var cols = el.querySelectorAll(".col"), digits = chars.filter(function (c) { return /\d/.test(c); }), N = cols.length;
    for (var i = 0; i < N; i++) {
      var c = cols[i], d = +digits[i], fromRight = N - 1 - i;
      if (fresh || Ch.reduced()) { c.style.transition = "none"; } else { c.style.transition = ""; c.style.transitionDelay = (fromRight * 30) + "ms"; }
      c.style.transform = "translateY(" + (-d) + "em)";
      if (fresh) { void c.offsetHeight; c.style.transition = ""; }
    }
    el.setAttribute("aria-label", text);
  }

  /* ---------- audit beam: 350ms per layer, top to bottom, then 150ms to green/red; waits on a layer the server hasn't sent ---------- */
  var AUD = {}, AUDR = {}, AUDF = {};
  function audResults(layers) {   // index 0..7 -> "green" | "red" | "grey" | null (not sent yet)
    var r = [null, null, null, null, null, null, null, null];
    (layers || []).forEach(function (l) {
      var i = (l.n || 0) - 1; if (i < 0 || i > 7) return;
      var st = l.state || (l.pass === true ? "green" : l.pass === false ? "red" : (l.value === "not checked" || l.pass === null) ? "grey" : null);
      r[i] = st;
    });
    return r;
  }
  function audAdvance(key) {
    var res = AUDR[key] || [], a = AUD[key], now = performance.now();
    if (!a) a = AUD[key] = { done: 0, t: now, stop: false };
    if (Ch.reduced()) { a.done = 8; a.stop = true; return a; }
    while (a.done < 8 && !a.stop) {
      if (a.done > 0 && res[a.done - 1] === "red") { a.stop = true; break; }
      if (res[a.done] === "grey") { a.stop = true; break; }
      if (now - a.t < 350) break;           // the beam is reading this layer
      if (res[a.done] == null) break;       // server slower: the beam waits on this layer
      a.done++; a.t = now + 150;            // 150ms to green/red, then the next layer
    }
    if (a.done >= 8) a.stop = true;
    return a;
  }
  function audTick() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-aud]"), function (el) {
      var key = el.getAttribute("data-aud"), i = +el.getAttribute("data-i"), a = audAdvance(key), res = AUDR[key] || [];
      var now = performance.now(), cls;
      if (i < a.done) cls = res[i] || "";
      else if (a.stop) cls = res[i] === "grey" || res[i] == null ? "" : "";
      else cls = (i === a.done && now >= a.t) ? "beam" : "";
      var base = el.getAttribute("data-base");
      el.className = base + (cls ? " " + cls : "");
      var v = el.querySelector("[data-val]"); if (v) v.style.visibility = i < a.done ? "visible" : "hidden";
      var mk = el.querySelector(".mark"); if (mk) { mk.className = "mark " + (i < a.done ? res[i] || "" : ""); mk.textContent = i < a.done ? (res[i] === "green" ? "✓" : res[i] === "red" ? "✕" : "–") : ""; }
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-aud-final]"), function (el) {
      var key = el.getAttribute("data-aud-final"), a = audAdvance(key), done = a.stop && audComplete(key);
      el.style.visibility = done ? "visible" : "hidden";
      var tk = document.querySelector('[data-aud-taking="' + key + '"]'); if (tk) tk.textContent = done ? (AUDF[key] || "") : "taking apart...";
    });
  }
  function audComplete(key) { var r = AUDR[key] || []; if (r.indexOf("red") >= 0) return true; return r.every(function (x) { return x != null; }); }
  setInterval(audTick, 50);

  /* ---------- executor bar: "Executing... N%" then "✓ Filled" ---------- */
  var EXEC = { id: undefined, p: 1 };
  function execWatch(ex) {
    if (!ex || ex.lastSignalId == null) return;
    if (EXEC.id === undefined) { EXEC.id = ex.lastSignalId; return; }     // first load: no replay
    if (ex.lastSignalId !== EXEC.id) {
      EXEC.id = ex.lastSignalId; EXEC.p = 0;
      Ch.anim(1200, function (p) { EXEC.p = p; var b = $("#ex-bar i"), t = $("#ex-txt"); if (b) b.style.width = Math.round(p * 100) + "%"; if (t) t.textContent = p < 1 ? "Executing... " + Math.round(p * 100) + "%" : "✓ Filled"; });
    }
  }

  /* ---------- screens ---------- */
  var root = $("#app"), chart = null, range = (function () { try { return localStorage.getItem(LS_RANGE) || "LIVE"; } catch (e) { return "LIVE"; } })();
  function screen(id) { var s = $("#s-" + id); Array.prototype.forEach.call(root.querySelectorAll(".screen"), function (x) { x.classList.toggle("on", x === s); }); return s; }
  function paperBadge() { var m = (D.state && D.state.mode) || (D.account && D.account.mode); return m === "LIVE" ? '<span class="pill live">LIVE</span>' : (m ? '<span class="pill paper">PAPER</span>' : ""); }
  function unread() {
    var p = D.pushes && D.pushes.pushes; if (!p || !p.length) return false;
    var seen = ""; try { seen = localStorage.getItem(LS_SEEN) || ""; } catch (e) {}
    return String(p[0].ts || "") > seen;
  }

  function render() {
    var tab = curTab();
    Array.prototype.forEach.call(document.querySelectorAll(".tabbar button"), function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === tab); });
    if (route.view === "coin") return renderCoin();
    if (route.view === "audit") return renderAudit();
    if (route.tab === "agents") return renderAgents();
    if (route.tab === "activity") return renderActivity();
    if (route.tab === "account") return renderAccount();
    return renderHome();
  }

  /* ---------- GB-8: profits & losses on Home (real numbers only) ---------- */
  var ACT = { rows: [], next: undefined, loading: false };
  function signedMoney(v) { if (v == null || isNaN(v)) return "n/a"; var s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < -0.004 ? "-$" : v > 0.004 ? "+$" : "$") + s; }
  function pnlCls(v) { return v == null || isNaN(v) ? "sec" : v < -0.004 ? "red" : v > 0.004 ? "green" : "sec"; }
  function allActivityRows() {
    var rows = (D.activity && D.activity.rows) || [];
    return rows.concat(D.more || [], ACT.rows);
  }
  function loadOlderActivity() {   // closed trades older than the first activity page (for realized P&L / wins / losses)
    if (ACT.loading || !D.activity) return;
    var nb = ACT.next === undefined ? (D.nextBefore === undefined ? D.activity.nextBefore : D.nextBefore) : ACT.next;
    if (!nb) { ACT.next = null; return; }
    ACT.loading = true;
    get("activity/" + nb + ".json").then(function (v) {
      ACT.rows = ACT.rows.concat(v.rows || []); ACT.next = v.nextBefore || null; ACT.loading = false; render();
      if (ACT.next) loadOlderActivity();
    }, function () { ACT.loading = false; });
  }
  function closedTrades() {
    var seen = {}, out = [];
    allActivityRows().forEach(function (r) {
      if ((r.kind !== "sold" && r.kind !== "stopped") || seen[r.id]) return;
      var m = /([+-]?)\$([\d,]+(?:\.\d+)?)/.exec(String(r.value || "")); if (!m) return;
      seen[r.id] = 1;
      var v = parseFloat(m[2].replace(/,/g, "")); if (m[1] === "-") v = -v;
      out.push({ id: r.id, ts: r.ts, kind: r.kind, mint: r.mint, name: String(r.title || "").replace(/^(Sold|Stopped)\s+/, ""), pnl: v, url: r.coin_url });
    });
    out.sort(function (a, b) { return tms(b.ts) - tms(a.ts); });
    return out;
  }
  function etShort(ts) {
    var d = new Date(tms(ts)); if (isNaN(d)) return "";
    var today = new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" }) === d.toLocaleDateString("en-US", { timeZone: "America/New_York" });
    var tm = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    return today ? tm : d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) + ", " + tm;
  }
  function exitLabel(reason, kind) {
    if (!reason) return kind === "stopped" ? "Stopped" : "Sold";
    var r = String(reason);
    if (r === "stop") return "Stopped";
    if (r === "trail") return "Trailed out";
    if (r === "timeout") return "Timeout";
    return r.charAt(0).toUpperCase() + r.slice(1);
  }
  function copyBadge(lbl) {
    return lbl ? '<span class="badge-copy">Copy · ' + esc(lbl) + "</span>" : "";
  }
  function momBadge(mom, score) {
    if (!mom) return "";
    var m = String(mom).toLowerCase();
    var cls = m === "gaining" ? "mom-gaining" : m === "fading" ? "mom-fading" : "mom-steady";
    var txt = m.charAt(0).toUpperCase() + m.slice(1) + (score != null ? " " + score : "");
    return '<span class="badge-mom ' + cls + '">' + esc(txt) + "</span>";
  }
  function openTradesHTML(st) {
    var opens = Array.isArray(st.openTrades) ? st.openTrades : [];
    if (!opens.length) return '<div class="list"><div class="empty">No open positions right now</div></div>';
    return '<div class="list pnl-list">' + opens.map(function (o) {
      var pnl = o.pnlUsd, pp = o.pnlPct;
      var iconCls = pnl == null ? "open" : (pnl >= 0 ? "win" : "loss");
      var iconTxt = pnl == null ? "●" : (pnl >= 0 ? "↗" : "↘");
      var bought = o.openedAt ? "Bought " + etShort(o.openedAt) + " ET" : "";
      var sz = o.sizeUsd != null ? money(o.sizeUsd) : "";
      var meta = [bought, sz].filter(Boolean).join(" · ");
      var th = o.thesis ? '<div class="pos-thesis">' + esc(o.thesis) + "</div>" : "";
      var rv = '<span class="rv-col num"><span class="rv ' + pnlCls(pnl) + '">' + (pnl == null ? "—" : esc(signedMoney(pnl))) + "</span>" +
        (pp != null ? '<span class="rv-sub ' + pnlCls(pp) + '">' + esc(pct(pp)) + "</span>" : "") + "</span>";
      return '<button class="lrow pos-row" data-open="coin" data-mint="' + esc(o.mint) + '">' +
        '<span class="kicon ' + iconCls + '">' + iconTxt + "</span>" +
        '<span class="lt"><div class="t1"><span>' + esc(o.name || o.symbol || "?") + "</span>" + copyBadge(o.copyLabel) + momBadge(o.momentum) + "</div>" +
        (meta ? '<div class="pos-meta num">' + esc(meta) + "</div>" : "") + th + "</span>" + rv + "</button>";
    }).join("") + "</div>";
  }
  function pnlSummaryHTML(st) {
    var ch = D.chart, nightStart = ch && ch.startValue != null ? ch.startValue : null;
    var allPts = ch && ch.ranges && ch.ranges.ALL && ch.ranges.ALL.points || [];
    var firstStart = allPts.length ? allPts[0].value : null;
    var bal = st.balance;
    var nightNet = nightStart != null ? bal - nightStart : null;
    var allNet = firstStart ? bal - firstStart : null;
    var stClosed = Array.isArray(st.closedTrades) ? st.closedTrades : null;
    var closed = stClosed ? stClosed.map(function (c) { return { pnl: c.pnlUsd || 0 }; }) : closedTrades();
    var realized = closed.reduce(function (a, c) { return a + c.pnl; }, 0);
    var wins = closed.filter(function (c) { return c.pnl > 0; }).length, losses = closed.filter(function (c) { return c.pnl < 0; }).length;
    var complete = !!stClosed || ACT.next === null || (D.activity && !D.activity.nextBefore && ACT.next === undefined);
    var openList = Array.isArray(st.openTrades) ? st.openTrades : null;
    var unreal = openList ? openList.reduce(function (a, o) { return a + (o.pnlUsd || 0); }, 0) : (complete && allNet != null ? allNet - realized : null);
    var nightPct = nightStart ? nightNet / nightStart * 100 : st.todayPct;
    var allPct = firstStart ? allNet / firstStart * 100 : null;
    var isLive = st.mode === "LIVE";
    var liveNet = isLive ? (st.liveNetUsd != null ? st.liveNetUsd : ((realized || 0) + (unreal || 0))) : nightNet;
    var livePct = isLive ? (st.todayPct != null ? st.todayPct : 0) : nightPct;
    var liveSub = isLive
      ? '<div class="pnl-sub num"><span>' + (st.solBalance != null ? esc(st.solBalance.toFixed(4)) + " SOL cash" : "Live burner wallet") +
        (st.liveTotalSol != null ? " · " + esc(st.liveTotalSol.toFixed(4)) + " SOL total" : "") +
        (st.walletShort ? " · " + esc(st.walletShort) : "") + "</span></div>"
      : '<div class="pnl-sub num"><span>Started tonight at ' + esc(money(nightStart)) + '</span>' +
        (allNet != null && firstStart !== nightStart ? '<span>All-time <span class="' + pnlCls(allNet) + '">' + esc(signedMoney(allNet)) + ' (' + esc(pct(allPct)) + ')</span> from ' + esc(money(firstStart)) + '</span>' : "") + "</div>";
    var hero = (isLive ? liveNet == null : nightNet == null) ? "" :
      '<div class="pnl-hero"><span class="pnl-big num ' + pnlCls(liveNet) + '">' + esc(signedMoney(liveNet)) + '</span>' +
      '<span class="pnl-pct num ' + pnlCls(liveNet) + '">' + esc(pct(livePct)) + '</span>' +
      '<span class="pnl-lbl">' + (isLive ? "Live P&amp;L" : (liveNet < -0.004 ? "Net loss" : liveNet > 0.004 ? "Net profit" : "Net") + " tonight") + '</span></div>' + liveSub;
    var strip = '<div class="pnl-strip">' +
      '<div class="pnl-cell"><div class="k">Realized</div><div class="v num ' + pnlCls(realized) + '">' + (closed.length || complete ? esc(signedMoney(realized)) : "n/a") + '</div><div class="s">' + closed.length + " closed</div></div>" +
      '<div class="pnl-cell"><div class="k">Open trades</div><div class="v num ' + pnlCls(unreal) + '">' + (unreal == null ? "…" : esc(signedMoney(unreal))) + '</div><div class="s">' + esc(st.openPositions == null ? "" : st.openPositions + " open") + "</div></div>" +
      '<div class="pnl-cell"><div class="k">Wins / Losses</div><div class="v num"><span class="green">' + wins + '</span><span class="ter"> / </span><span class="red">' + losses + '</span></div><div class="s">closed trades</div></div>' +
      "</div>";
    var cRows = Array.isArray(st.closedTrades) && st.closedTrades.length ? st.closedTrades : null;
    var list;
    if (cRows) {
      list = '<div class="list pnl-list">' + cRows.slice(0, 10).map(function (c) {
        var pnl = c.pnlUsd != null ? c.pnlUsd : 0;
        var times = (c.openedAt ? "Bought " + etShort(c.openedAt) : "") + (c.openedAt && c.closedAt ? " · " : "") + (c.closedAt ? "Sold " + etShort(c.closedAt) : "");
        if (times) times += " ET";
        var sub = exitLabel(c.exitReason, pnl < 0 ? "stopped" : "sold");
        var rv = '<span class="rv-col num"><span class="rv ' + pnlCls(pnl) + '">' + esc(signedMoney(pnl)) + "</span>" +
          (c.pnlPct != null ? '<span class="rv-sub ' + pnlCls(c.pnlPct) + '">' + esc(pct(c.pnlPct)) + "</span>" : "") + "</span>";
        var inner = '<span class="kicon ' + (pnl >= 0 ? "win" : "loss") + '">' + (pnl >= 0 ? "↗" : "↘") + "</span>" +
          '<span class="lt"><div class="t1"><span>' + esc(c.name || c.symbol || "?") + "</span>" + copyBadge(c.copyLabel) + "</div>" +
          (times ? '<div class="pos-meta num">' + esc(times) + "</div>" : "") +
          '<div class="pos-thesis">' + esc(sub + (c.thesis ? " · " + c.thesis : "")) + "</div></span>" + rv;
        return '<button class="lrow pos-row" data-open="coin" data-mint="' + esc(c.mint) + '">' + inner + "</button>";
      }).join("") + "</div>";
    } else {
      list = closed.length ? '<div class="list pnl-list">' + closed.slice(0, 6).map(function (c) {
        var inner = '<span class="kicon ' + (c.pnl >= 0 ? "win" : "loss") + '">' + (c.pnl >= 0 ? "↗" : "↘") + "</span>" +
          '<span class="lt"><div class="t1">' + esc(c.name || "?") + '</div><div class="t2">' + (c.kind === "stopped" ? "Stopped" : "Sold") + " · " + esc(etShort(c.ts)) + " ET</div></span>" +
          '<span class="rv num ' + pnlCls(c.pnl) + '">' + esc(signedMoney(c.pnl)) + "</span>";
        return '<button class="lrow" data-open="coin" data-mint="' + esc(c.mint) + '">' + inner + "</button>";
      }).join("") + "</div>" : '<div class="list"><div class="empty">No closed trades yet</div></div>';
    }
    return { hero: hero, strip: strip, openList: openTradesHTML(st), list: list, nightNet: nightNet };
  }
  function bindScrub(cv) {
    if (!cv || cv._scrub) return; cv._scrub = true;
    var active = false;
    function move(e) { if (chart) chart.setScrub(e.clientX); }
    cv.addEventListener("pointerdown", function (e) { active = true; try { cv.setPointerCapture(e.pointerId); } catch (x) {} move(e); });
    cv.addEventListener("pointermove", function (e) { if (active || e.pointerType === "mouse") move(e); });
    function end() { active = false; if (chart) chart.clearScrub(); }
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end); cv.addEventListener("pointerleave", end);
  }

  /* Home */
  function homeNav() {
    return '<div class="navbar"><button class="tap" data-act="account" aria-label="Account"><span class="avatar">S</span></button>' +
      '<button class="tap brand" data-act="agents">Grok Bot<span class="chev">›</span></button>' +
      '<button class="tap" data-act="search" aria-label="Search">' + ICON.search + "</button>" +
      '<button class="tap bell" data-act="bell" aria-label="Notifications">' + ICON.bell + '<span class="dot' + (unread() ? "" : " hidden") + '" id="belldot"></span></button></div>';
  }
  function renderHome() {
    var s = screen("home");
    if (!D.state) {
      s._built = false; chart = null;
      s.innerHTML = homeNav() + '<div id="h-err">' + errRow() + "</div>" +
        '<div class="balance-wrap">' + sk(72, "70%") + '<div style="height:10px"></div>' + sk(22, "40%") + "</div>" +
        '<div class="chartbox">' + sk(240, "100%", "border-radius:0") + "</div>" +
        '<div class="ranges">' + RANGES.map(function () { return sk(36, "44px"); }).join("") + "</div>" +
        '<div class="section-h"><h2>Agents</h2></div><div class="carousel">' + sk(0, "", "flex:0 0 var(--cardw);aspect-ratio:504/470;border-radius:calc(var(--cardw) * 42 / 504);height:auto") + "</div>" +
        '<div class="section-h"><h2>Activity</h2></div><div class="list">' + [1, 2, 3].map(function () { return '<div class="lrow">' + sk(36, "36px", "border-radius:50%") + '<div class="lt">' + sk(16, "60%") + '<div style="height:6px"></div>' + sk(12, "40%") + "</div></div>"; }).join("") + "</div>";
      return;
    }
    if (!s._built) {
      s.innerHTML = '<div id="h-nav"></div><div id="h-err"></div>' +
        '<div class="balance-wrap"><div class="balance-row"><div class="bal-lbl">Balance</div><span id="h-badge"></span></div>' +
        '<div class="balance-row"><div class="balance num" id="h-bal"></div></div>' +
        '<div id="h-pnl"></div></div>' +
        '<div class="chartcard"><div class="chart-h"><span class="chart-t" id="h-chart-t">Balance</span><span class="chart-legend"><i class="lg-base"></i>Start <i class="lg-buy"></i>Buy <i class="lg-win"></i>Profit <i class="lg-loss"></i>Loss</span></div>' +
        '<div class="chartbox"><canvas id="h-chart"></canvas><div class="chart-empty hidden" id="h-empty">Waiting for the first trade</div></div>' +
        '<div class="ranges" id="h-ranges">' + RANGES.map(function (r) { return '<button data-range="' + r + '">' + r + "</button>"; }).join("") + "</div></div>" +
        '<div id="h-strip"></div>' +
        '<div class="section-h"><h2 id="h-open-h">Open positions</h2></div><div id="h-open"></div>' +
        '<div class="section-h"><h2>Closed trades</h2><button class="tap link" data-act="activity">See all</button></div><div id="h-closed"></div>' +
        '<div class="section-h"><h2 id="h-agents-h">Agents</h2></div><div class="carousel" id="h-cards">' +
        AGENTS.map(function (a) { return '<div class="acard" id="card-' + a + '" data-card="' + a + '"></div>'; }).join("") + "</div>" +
        '<div class="section-h"><h2>Activity</h2><button class="tap link" data-act="activity">See all</button></div><div id="h-act"></div>';
      s._built = true; chart = new Ch.LineChart($("#h-chart"));
    }
    var st = D.state;
    $("#h-nav").innerHTML = homeNav(); $("#h-err").innerHTML = errRow();
    odo($("#h-bal"), money(st.balance));
    $("#h-badge").innerHTML = paperBadge();
    loadOlderActivity();
    var PS = pnlSummaryHTML(st);
    $("#h-pnl").innerHTML = PS.hero || ('<div class="today num" id="h-today"><span class="' + ((st.todayPct || 0) >= 0 ? "green" : "red") + '">' + esc(pct(st.todayPct)) + '</span> <span class="sec">today</span></div>');
    $("#h-strip").innerHTML = PS.strip;
    var openCount = Array.isArray(st.openTrades) ? st.openTrades.length : (st.openPositions || 0);
    $("#h-open-h").textContent = openCount ? "Open positions · " + openCount : "Open positions";
    $("#h-open").innerHTML = PS.openList;
    $("#h-closed").innerHTML = PS.list;
    var RT = { LIVE: "Tonight", "1H": "Last hour", "4H": "Last 4 hours", "1D": "Last 24 hours", "1W": "Last 7 days", ALL: "All time" };
    $("#h-chart-t").textContent = RT[range] || "Balance";
    bindScrub($("#h-chart"));
    Array.prototype.forEach.call(document.querySelectorAll("#h-ranges button"), function (b) { b.classList.toggle("on", b.getAttribute("data-range") === range); });
    var R = D.chart && D.chart.ranges && D.chart.ranges[range];
    var marks = (R && R.marks) || [];
    if (D.chart) {
      var base = D.chart.startValue;
      if ((range === "ALL" || range === "1D" || range === "1W") && D.chart.ranges.ALL && (D.chart.ranges.ALL.points || []).length) base = D.chart.ranges.ALL.points[0].value;
      chart.set((R && R.points) || [], base, marks);
    }
    $("#h-empty").classList.toggle("hidden", !!(D.chart && (D.chart.ranges.ALL.marks || []).length));
    var running = AGENTS.filter(function (a) { return st.agents[a] && !st.agents[a].paused; }).length;
    $("#h-agents-h").textContent = "Agents · " + running + " running";
    AGENTS.forEach(function (a) { $("#card-" + a).innerHTML = cardHTML(a, st.agents[a] || {}); });
    var ring = $("#ring-analyst"); if (ring) Ch.drawRing(ring, st.agents.analyst && st.agents.analyst.score, st.minScore);
    execWatch(st.agents.executor);
    var rows = (D.activity && D.activity.rows || []).slice(0, 5);
    $("#h-act").innerHTML = rows.length ? '<div class="list">' + rows.map(actRow).join("") + "</div>" : '<div class="list"><div class="empty">Nothing yet tonight</div></div>';
  }

  function cardHTML(a, c) {
    var col = ACOL[a], head = '<div class="ah"><span class="aname" style="color:' + col + '">' + ANAME[a] + '</span><span class="dotc" style="background:' + (c.paused ? "var(--ter)" : col) + '"></span></div>';
    if (a === "scanner") {
      var feed = (c.feed || []).slice(0, 6);
      return head + '<div class="astat num">' + esc(c.count || "0 pools") + "</div>" +
        (feed.length ? '<div class="feed">' + feed.map(function (f) {
          var liq = f.liquidity_usd != null ? " · liq " + compact(f.liquidity_usd) : "";
          return f.verdict === "pass" ? '<div class="row passed"><span class="l">' + esc(f.name || "?") + esc(liq) + '</span><span class="r">→ auditor</span></div>'
            : '<div class="row killed"><span class="l">' + esc(f.name || "?") + esc(liq) + '</span><span class="r">' + esc(f.reason || "") + "</span></div>";
        }).join("") + "</div>" : '<div class="asub" style="margin-top:auto;margin-bottom:auto;text-align:center">Listening for graduations</div>');
    }
    if (a === "auditor") {
      var key = "card:" + (c.lastMint || ""), res = audResults(c.layers);
      AUDR[key] = res;
      var red = (c.layers || []).filter(function (l) { return l.state === "red"; })[0];
      AUDF[key] = red ? (red.value || "rejected") : "8/8 → Executor";
      var strips = ""; for (var i = 0; i < 8; i++) strips += '<div class="strip" data-aud="' + esc(key) + '" data-i="' + i + '" data-base="strip"></div>';
      return head + '<div class="astat num">' + esc(c.count || "0 taken apart") + '</div><div class="strips">' + strips + "</div>" +
        '<div class="asub" style="margin-top:12px" data-aud-taking="' + esc(key) + '">' + (c.lastMint ? "taking apart..." : "No coin taken apart yet") + "</div>" +
        '<div class="asub" style="margin-top:auto">' + esc((c.rejected == null ? 0 : c.rejected) + " rejected") + "</div>" + (c.lastMint ? '<span data-aud-final="' + esc(key) + '"></span>' : "");
    }
    if (a === "analyst") {
      return head + '<div class="astat">' + esc(c.label || "Scoring") + '</div><canvas class="ring" id="ring-analyst"></canvas>' +
        '<div class="asub" style="text-align:center">' + (c.score == null ? "No score yet" : (c.green ? '<span class="green">green</span>' : "below " + esc(D.state.minScore)) + (c.lastName ? " · " + esc(c.lastName) : "")) + "</div>";
    }
    if (a === "executor") {
      var anim = EXEC.p < 1, filled = c.status === "bought" || c.status === "filled" || c.status === "done";
      var txt = anim ? "Executing... " + Math.round(EXEC.p * 100) + "%" : (c.size ? (filled ? "✓ Filled" : esc(c.status || "")) : "No trade yet");
      var w = anim ? Math.round(EXEC.p * 100) : (filled ? 100 : 0);
      return head + '<div class="astat num">' + esc(c.count || "0 trades") + '</div><div class="asub num">' + esc(c.size || "") + "</div>" +
        '<div class="bar" id="ex-bar"><i style="width:' + w + '%"></i></div><div class="asub" id="ex-txt" style="margin-top:8px">' + txt + "</div>";
    }
    var status = c.status || c.lastExit || "Guarding";
    var pills = c.pills || {};
    return head + '<div class="astat">' + esc(status) + '</div><div class="asub">' + (c.open ? esc(c.open + " open position" + (c.open > 1 ? "s" : "")) : "No open position") + "</div>" +
      '<div class="pills">' + (pills.stop ? '<span class="tpill red">' + esc(pills.stop) + "</span>" : "") + (pills.trail ? '<span class="tpill green">' + esc(pills.trail) + "</span>" : "") + "</div>";
  }

  function actRow(r) {
    var map = { bought: ["var(--blue)", "↗"], sold: ["var(--green)", "$"], stopped: ["var(--red)", "↘"], rejected: ["#3a3a3c", "×"] };
    var m = map[r.kind] || ["#3a3a3c", "•"], cls = r.kind === "sold" ? "green" : r.kind === "stopped" ? "red" : r.kind === "rejected" ? "ter" : "";
    var target = r.kind === "rejected" ? "audit" : "coin";
    return '<button class="lrow" data-open="' + target + '" data-mint="' + esc(r.mint || "") + '"><span class="kicon" style="background:' + m[0] + '">' + m[1] + "</span>" +
      '<span class="lt"><div class="t1">' + esc(r.title) + '</div><div class="t2">' + esc(localSub(r)) + '</div></span><span class="rv num ' + cls + '">' + esc(r.value || "") + "</span></button>";
  }

  /* Agents tab */
  function renderAgents() {
    var s = screen("agents"), st = D.state;
    var h = '<div class="navbar"><h1>Agents</h1></div>' + errRow();
    if (!st) {
      s.innerHTML = h + AGENTS.map(function () { return sk(220, "100%", "border-radius:18px;margin-bottom:14px"); }).join("");
      return;
    }
    h += '<p class="note" style="margin:0 0 12px">Pause and resume go through Telegram commands on this plan; switches here are read-only.</p>';
    AGENTS.forEach(function (a) {
      var c = st.agents[a] || {}, d = D.decisions[a], paused = d ? d.paused : c.paused, locked = d ? d.pauseLocked : (a === "risk" && c.open > 0);
      var decs = d ? (d.decisions || []).slice(0, 20) : null;
      h += '<div class="agentfull" id="ag-' + a + '"><div class="ah"><span class="dotc" style="background:' + (paused ? "var(--ter)" : "var(--green)") + '"></span>' +
        '<span class="nm" style="color:' + ACOL[a] + '">' + ANAME[a] + '</span><span class="sec num">' + esc((c.today == null ? "-" : c.today) + " today") + "</span>" +
        (locked ? '<span title="locked while a position is open">' + ICON.lock + "</span>" : "") +
        '<span class="switchwrap"><button class="switch' + (paused ? "" : " on") + '" disabled aria-label="' + (paused ? "paused" : "running") + '" data-act="ro-pause" data-agent="' + a + '"></button></span></div>' +
        '<div class="small" style="margin-bottom:6px">' + (paused ? "Paused" : "Running") + (locked ? " · pause locked while a position is open" : "") + "</div>";
      if (decs === null) h += sk(14, "90%") + '<div style="height:8px"></div>' + sk(14, "70%");
      else if (!decs.length) h += '<div class="small" style="padding:8px 0">No decisions yet tonight</div>';
      else h += decs.map(function (x) {
        return '<div class="dec"><span class="sec num">' + esc(hm(x.ts)) + "</span>" + ext(x.coin_url, "", esc(x.name || (x.mint || "").slice(0, 6))) +
          '<span class="' + (/pass|buy|bought|green|sold|exit/i.test(x.verdict || "") ? "green" : /kill|reject|stop/i.test(x.verdict || "") ? "red" : "sec") + '">' + esc(x.verdict || "") + "</span>" +
          '<span class="why">' + esc(x.reason || "") + "</span></div>";
      }).join("");
      h += '<button class="tap link" style="color:var(--blue);margin-top:6px" data-act="settings" data-group="' + a + '">Settings ›</button></div>';
    });
    s.innerHTML = h;
  }

  /* Activity tab */
  function renderActivity() {
    var s = screen("activity"), h = '<div class="navbar"><h1>Activity</h1></div>' + errRow();
    if (!D.activity) { s.innerHTML = h + '<div class="list">' + [1, 2, 3, 4, 5, 6].map(function () { return '<div class="lrow">' + sk(36, "36px", "border-radius:50%") + '<div class="lt">' + sk(16, "60%") + '<div style="height:6px"></div>' + sk(12, "40%") + "</div></div>"; }).join("") + "</div>"; return; }
    var rows = (D.activity.rows || []).concat(D.more);
    var nb = D.nextBefore === undefined ? D.activity.nextBefore : D.nextBefore;
    s.innerHTML = h + (rows.length ? '<div class="list">' + rows.map(actRow).join("") + "</div>" + (nb ? '<button class="more" data-act="more">Show earlier</button>' : "")
      : '<div class="list"><div class="empty">Nothing yet tonight</div></div>');
  }

  /* Account tab */
  function renderAccount() {
    var s = screen("account"), a = D.account, h = '<div class="navbar"><h1>Account</h1></div>' + errRow();
    if (!a) { s.innerHTML = h + '<div class="group-h">Mode</div>' + sk(130, "100%", "border-radius:14px") + '<div style="height:22px"></div>' + sk(120, "100%", "border-radius:14px") + '<div class="group-h">Settings</div>' + sk(300, "100%", "border-radius:14px"); return; }
    var ro = '<p class="note" style="margin:6px 16px 0">' + esc(a.readOnlyNote || "Read-only here; change it in Telegram.") + "</p>";
    h += '<div class="group-h">Mode</div><div class="list"><div class="srow"><div class="seg"><button class="' + (a.mode !== "LIVE" ? "on" : "") + '" disabled>PAPER</button><button class="' + (a.mode === "LIVE" ? "on" : "") + '" disabled>LIVE</button></div>' +
      '<div class="small" style="margin-top:6px">Going LIVE asks you to type LIVE. In Telegram: paper | live.</div></div>' +
      '<div class="srow"><div class="top"><span>Stack</span><input type="text" class="num" value="' + esc(money(a.stack)) + '" readonly aria-readonly="true"></div><div class="small">In Telegram: stack {usd}</div></div></div>' + ro;
    h += '<div class="list" style="margin-top:22px">' +
      (safeUrl(a.profile_url) ? '<a class="lrow" href="' + esc(a.profile_url) + '" target="_blank" rel="noopener"><span class="lt"><div class="t1">Your FOMO profile</div></span><span class="ter">›</span></a>' : '<div class="lrow"><span class="lt"><div class="t1">Your FOMO profile</div><div class="t2">n/a</div></span></div>') +
      '<button class="lrow" data-act="invite"><span class="lt"><div class="t1">Invite a friend</div></span><span class="ter">›</span></button></div>';
    var S = D.settings;
    var groups = [["scanner", ["scanner"]], ["auditor", ["auditor"]], ["analyst", ["analyst", "analyst_rules"]], ["executor", ["executor"]], ["risk", ["risk"]], ["desk", ["desk"]]];
    if (!S) h += '<div class="group-h">Settings</div>' + sk(300, "100%", "border-radius:14px");
    else groups.forEach(function (g) {
      var rows = "";
      g[1].forEach(function (grp) {
        var vals = (S.settings || {})[grp] || {};
        Object.keys(vals).forEach(function (k) { rows += settingRow(grp + "." + k, vals[k], (S.bounds || {})[grp + "." + k]); });
      });
      if (rows) h += '<div class="group-h" id="set-' + g[0] + '">' + (ANAME[g[0]] || "Desk") + '</div><div class="list">' + rows + "</div>";
    });
    if (S) h += '<p class="note" style="margin:6px 16px 0">Settings are read-only here: change them in Telegram with set {key} {value}, e.g. set stop to -8%.</p>';
    var tg = a.notifier === "telegram";
    h += '<div class="group-h">Notifications</div><div class="list"><div class="lrow"><span class="lt"><div class="t1">Telegram</div><div class="t2">' + (tg ? "Connected" : "Not connected") + "</div></span>" +
      '<span class="dotc" style="background:' + (tg ? "var(--green)" : "var(--ter)") + '"></span></div>' +
      '<button class="lrow" data-act="testpush"><span class="lt"><div class="t1" style="color:var(--blue)">Send test push</div><div class="t2">Through Telegram on this plan</div></span></button>' +
      '<div class="lrow"><span class="lt"><div class="t1">Web push</div><div class="t2">No web push here: Telegram only</div></span><span class="ter">Off</span></div></div>';
    h += '<p class="note" style="margin:16px 16px 24px">Data updated ' + esc(hms(a.generatedAt)) + "</p>";
    s.innerHTML = h;
  }
  function settingRow(key, val, b) {
    var label = key.split(".").slice(1).join(".").replace(/_/g, " ");
    var top = '<div class="top"><span>' + esc(label) + '</span>';
    if (typeof val === "boolean" || (b && b.kind === "bool"))
      return '<div class="srow">' + top + '<span class="switchwrap"><button class="switch' + (val ? " on" : "") + '" disabled aria-label="' + esc(label) + '"></button></span></div><div class="small mono">' + esc(key) + "</div></div>";
    if (b && b.choices) return '<div class="srow">' + top + '<input type="text" value="' + esc(val) + '" readonly></div><div class="small mono">' + esc(key) + " · " + esc(b.choices.join(" | ")) + "</div></div>";
    if (typeof val === "number") {
      var lo = b && b.lo != null ? b.lo : 0, hi = b && b.hi != null ? b.hi : Math.max(1, val * 2), stp = b && b.kind === "int" ? 1 : "any";
      return '<div class="srow">' + top + '<input type="number" class="num" value="' + esc(val) + '" readonly></div>' +
        '<input type="range" min="' + lo + '" max="' + hi + '" step="' + stp + '" value="' + esc(val) + '" disabled aria-label="' + esc(label) + '"><div class="small mono">' + esc(key) + " · " + esc(lo + " to " + hi) + "</div></div>";
    }
    return '<div class="srow">' + top + '<input type="text" value="' + esc(Array.isArray(val) ? val.join(", ") : val) + '" readonly></div><div class="small mono">' + esc(key) + "</div></div>";
  }

  /* Coin screen */
  function coinIndex(mint) { return ((D.coins && D.coins.coins) || []).filter(function (c) { return c.mint === mint; })[0]; }
  function renderCoin() {
    var s = screen("coin"), c = D.coin[route.mint], idx = coinIndex(route.mint);
    var h = '<div class="navbar"><button class="tap back" data-act="back">‹ Back</button><span style="flex:1"></span>' + paperBadge() + "</div>" + errRow();
    if (!c) { s.innerHTML = h + '<div style="margin-top:10px">' + sk(30, "60%") + '<div style="height:8px"></div>' + sk(16, "40%") + '<div style="height:14px"></div>' + sk(70, "70%") + '<div style="height:14px"></div>' + sk(260, "100%") + '<div style="height:14px"></div>' + sk(120, "100%") + "</div>"; return; }
    if (c.missing) {
      s.innerHTML = h + '<div class="coin-h"><span class="cn">' + esc(idx ? idx.name || idx.symbol : "Coin") + '</span></div><div class="sec">' + esc(idx ? (idx.symbol || "") + " · Solana" + (idx.migratedAt ? " · " + age(idx.migratedAt) : "") : "Solana") + "</div>" +
        '<div class="empty">No live data for this coin yet</div>' + (idx && safeUrl(idx.coin_url) ? ext(idx.coin_url, "cta", "Buy on FOMO") : "");
      return;
    }
    var p = c.position, open = p && p.status === "open";
    var chip = c.auditChip ? '<span class="shield' + (c.auditChip === "8/8" ? "" : " redc") + '">⛨ ' + esc(c.auditChip) + "</span>" : "";
    h += '<div class="coin-h"><span class="cn">' + esc(c.name || c.symbol || "Coin") + "</span>" + chip + "</div>" +
      '<div class="sec">' + esc((c.symbol || "") + " · Solana" + (c.migratedAt ? " · " + age(c.migratedAt) : "")) + "</div>" +
      '<div class="price num">' + esc(price(c.price)) + "</div>";
    if (p && p.sinceEntryPct != null) h += '<div class="num ' + (p.sinceEntryPct >= 0 ? "green" : "red") + '" style="font-size:17px;font-weight:600">' + (p.sinceEntryPct >= 0 ? "▲ " : "▼ ") + esc(Math.abs(p.sinceEntryPct).toFixed(2)) + "% since entry</div>";
    h += '<div class="candlebox"><canvas id="c-candles"></canvas>' + ((c.candles || []).length ? "" : '<div class="chart-empty">No candles yet</div>') + "</div>";
    var st = c.stats || {};
    h += '<div class="stats"><div><div class="k">Market cap</div><div class="v num">' + esc(compact(st.marketCap)) + '</div></div><div><div class="k">Liquidity</div><div class="v num">' + esc(compact(st.liquidityUsd)) + "</div></div>" +
      '<div><div class="k">24h volume</div><div class="v num">' + esc(compact(st.volumeH24)) + '</div></div><div><div class="k">Holders</div><div class="v num">' + esc(c.holders == null || c.holders === "" ? "n/a" : (typeof c.holders === "number" ? c.holders.toLocaleString("en-US") : c.holders)) + "</div></div></div>";
    if (c.thesis || c.momentum) {
      h += '<div class="thesiscard"><div class="th-top"><span class="th-lbl">Thesis &amp; Momentum</span>' + momBadge(c.momentum, c.momentumScore) + "</div>" +
        (c.thesis ? '<div class="th-body">' + esc(c.thesis) + "</div>" : "") +
        (c.momentumReason ? '<div class="th-reason num">' + esc(c.momentumReason) + "</div>" : "") + "</div>";
    }
    if (p) {
      var who = p.copyLabel ? copyBadge(p.copyLabel) : '<span style="color:var(--green)">Executor</span>';
      var tLine = (p.openedAt ? "Bought " + etShort(p.openedAt) : "") + (!open && p.openedAt && p.closedAt ? " · " : "") + (!open && p.closedAt ? "Sold " + etShort(p.closedAt) : "");
      if (tLine) tLine += " ET";
      h += '<div class="poscard"><div class="ph num">Your position · ' + esc(money(p.sizeUsd)) + " in · " + who + "</div>" +
        (tLine ? '<div class="pos-times num">' + esc(tLine) + "</div>" : "");
      if (open) {
        h += '<div class="exitgrid"><div><div class="k">Stop line</div><div class="v num red">' + esc(price(p.stopLine)) + "</div></div>" +
          '<div><div class="k">Trail line</div><div class="v num green">' + esc(p.trailActive && p.trailLine ? price(p.trailLine) : "not armed") + "</div></div>" +
          '<div><div class="k">Timeout in</div><div class="v num">' + esc(dur(p.timeLeftS)) + "</div></div></div>";
      } else {
        h += '<div class="small" style="margin-top:6px">' + esc(exitLabel(p.exitReason) + (p.pnlUsd != null ? " · " + signedMoney(p.pnlUsd) : "")) + "</div>";
      }
      h += "</div>";
    }
    h += ext(c.coin_url, "cta", esc(c.button || (open ? "Sell on FOMO" : "Buy on FOMO")));
    s.innerHTML = h;
    var cv = $("#c-candles"); if (cv && (c.candles || []).length) Ch.drawCandles(cv, c.candles, open ? p.exitLine : null);
  }

  /* Auditor screen */
  function auditMint() { return route.view === "audit" ? (route.mint || (D.state && D.state.agents.auditor.lastMint) || null) : null; }
  function renderAudit() {
    var s = screen("audit"), mint = auditMint(), A = mint ? D.audit[mint] : null;
    var h = '<div class="navbar"><button class="tap back" data-act="back">‹ Back</button><h1 style="text-align:center">Auditor</h1><span style="min-width:64px"></span></div>' + errRow();
    if (!mint && D.state) { s.innerHTML = h + '<div class="empty">No coin taken apart yet</div>'; return; }
    if (!A) { s.innerHTML = h + '<div class="discs">' + [0, 1, 2, 3, 4, 5, 6, 7].map(function () { return '<div class="disc sk"></div>'; }).join("") + '</div><div class="list">' + sk(300, "100%") + "</div>"; return; }
    if (A.missing || !(A.layers || []).length) { s.innerHTML = h + '<div class="empty">No coin taken apart yet</div>'; return; }
    var key = "scr:" + mint; AUDR[key] = audResults(A.layers);
    var name = A.name || A.symbol || "this coin";
    AUDF[key] = A.passed === false ? "rejected" : "cleared";
    h += '<div class="coin-h" style="justify-content:center"><span class="cn" style="font-size:22px">' + esc(name) + "</span></div>";
    h += '<div class="discs">'; for (var i = 0; i < 8; i++) h += '<div class="disc" data-aud="' + esc(key) + '" data-i="' + i + '" data-base="disc"></div>'; h += "</div>";
    h += '<div class="verdict" data-aud-final="' + esc(key) + '" style="visibility:hidden">';
    if (A.passed === false) h += '<div class="big red">Rejected · ' + esc(A.reason || "") + '</div><div class="sec">Grok Bot won\'t buy ' + esc(name) + "</div>";
    else if (A.passed === true) h += '<div class="big green">Cleared · 8/8 parts</div><div class="sec">' + (A.sentToExecutor ? "Sent to Executor · " + esc(money(A.sentToExecutor.sizeUsd)) : "Passed to the Analyst") + "</div>";
    h += "</div>";
    var byN = {}; (A.layers || []).forEach(function (l) { byN[l.n] = l; });
    h += '<div class="list">';
    for (var n = 1; n <= 8; n++) {
      var l = byN[n] || { n: n, name: "Layer " + n, value: "" };
      h += '<div class="vrow" data-aud="' + esc(key) + '" data-i="' + (n - 1) + '" data-base="vrow"><span class="mark"></span><span class="nm">' + esc(l.name) + '</span><span class="val sec num" data-val>' + esc(l.value == null ? "" : l.value) + "</span></div>";
    }
    h += "</div>";
    h += '<div class="list" style="margin-top:14px"><div class="toggle-row"><span>Take apart before buying</span><span class="switchwrap"><button class="switch' + (A.enabled === false ? "" : " on") + '" disabled data-act="ro-auditor"></button></span></div></div>' +
      '<p class="note" style="margin:6px 16px 0">Read-only here. In Telegram: set auditor.enabled (turning it off asks twice).</p>';
    h += ext(A.coin_url, "cta", "Open on FOMO");
    s.innerHTML = h; audTick();
  }

  /* ---------- sheets ---------- */
  function sheet(inner) { var el = document.createElement("div"); el.className = "sheet"; el.innerHTML = '<div class="panel">' + inner + "</div>"; el.addEventListener("click", function (e) { if (e.target === el) el.remove(); }); document.body.appendChild(el); return el; }
  function openSearch() {
    var el = sheet('<input class="searchbox" type="search" placeholder="Name, symbol or mint" autocomplete="off" autocapitalize="off"><div class="list" id="sr"></div>');
    var inp = $("input", el), out = $("#sr", el);
    function upd() {
      var q = inp.value.trim().toLowerCase(), all = (D.coins && D.coins.coins) || [];
      var hits = q ? all.filter(function (c) { return (c.name || "").toLowerCase().indexOf(q) >= 0 || (c.symbol || "").toLowerCase().indexOf(q) >= 0 || (c.mint || "").toLowerCase().indexOf(q) === 0 || c.mint === inp.value.trim(); }).slice(0, 30) : all.slice(0, 10);
      out.innerHTML = hits.length ? hits.map(function (c) { return '<button class="lrow" data-open="coin" data-mint="' + esc(c.mint) + '"><span class="lt"><div class="t1">' + esc(c.name || c.symbol || "?") + '</div><div class="t2">' + esc((c.symbol || "") + " · " + c.mint.slice(0, 4) + "…" + c.mint.slice(-4)) + "</div></span></button>"; }).join("")
        : '<div class="empty">' + (D.coins ? "No coin matches" : "Loading coins…") + "</div>";
    }
    inp.addEventListener("input", upd); upd(); setTimeout(function () { inp.focus(); }, 50);
  }
  function openBell() {
    var p = (D.pushes && D.pushes.pushes) || [];
    sheet('<div class="section-h"><h2>Notifications</h2></div><div class="list">' + (p.length ? p.map(function (x) {
      return '<div class="lrow"><span class="lt"><div class="t1">' + esc(String(x.text || "").split("\n")[0]) + '</div><div class="t2">' + esc(hm(x.ts) + (x.sent ? " · sent" : " · logged")) + "</div></span>" + (safeUrl(x.url) ? ext(x.url, "link", "FOMO ›") : "") + "</div>";
    }).join("") : '<div class="empty">No pushes yet</div>') + "</div>");
    if (p.length) { try { localStorage.setItem(LS_SEEN, String(p[0].ts || "")); } catch (e) {} }
    var dot = $("#belldot"); if (dot) dot.classList.add("hidden");
  }
  function invite() {
    var u = D.account && safeUrl(D.account.SIGNUP_URL);
    if (!u) return toast("Invite link not available yet");
    if (navigator.share) { navigator.share({ url: u }).catch(function () {}); return; }
    copy(u);
  }
  function copy(u) {
    var done = function () { toast("Link copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(done, function () { fallbackCopy(u); done(); });
    else { fallbackCopy(u); done(); }
  }
  function fallbackCopy(u) { var t = document.createElement("textarea"); t.value = u; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} t.remove(); }

  /* ---------- events ---------- */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-tab],[data-act],[data-open],[data-range],[data-card]"); if (!b) return;
    if (b.hasAttribute("data-tab")) return go({ tab: b.getAttribute("data-tab") });
    if (b.hasAttribute("data-range")) { range = b.getAttribute("data-range"); try { localStorage.setItem(LS_RANGE, range); } catch (x) {} return render(); }
    if (b.hasAttribute("data-open")) {
      var sh = b.closest(".sheet"); if (sh) sh.remove();
      var mint = b.getAttribute("data-mint"); if (!mint) return;
      return go({ view: b.getAttribute("data-open"), mint: mint, from: curTab() });
    }
    if (b.hasAttribute("data-card")) {
      var a = b.getAttribute("data-card");
      if (a === "auditor") return go({ view: "audit", mint: D.state && D.state.agents.auditor.lastMint, from: "home" });
      go({ tab: "agents" }); var el = $("#ag-" + a); if (el) el.scrollIntoView(); return;
    }
    var act = b.getAttribute("data-act");
    if (act === "account" || act === "agents" || act === "activity") return go({ tab: act });
    if (act === "back") { if (history.state && history.length > 1) history.back(); else go({ tab: route.from || "home" }, true); return; }
    if (act === "search") return openSearch();
    if (act === "bell") return openBell();
    if (act === "invite") return invite();
    if (act === "testpush") return toast("Plan B: send a test from Telegram");
    if (act === "settings") { go({ tab: "account" }); var g = b.getAttribute("data-group"); setTimeout(function () { var t = $("#set-" + g); if (t) t.scrollIntoView(); }, 600); return; }
    if (act === "more") {
      var nb = D.nextBefore === undefined ? D.activity.nextBefore : D.nextBefore; if (!nb) return;
      get("activity/" + nb + ".json").then(function (v) { D.more = D.more.concat(v.rows || []); D.nextBefore = v.nextBefore || null; render(); }, function () { toast("Couldn't load earlier rows"); });
    }
  });
  window.addEventListener("resize", function () { if (chart) chart.draw(); render(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) cycle(); });

  render(); cycle();
})();
