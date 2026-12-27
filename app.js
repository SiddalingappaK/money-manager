/* Money Manager – phone app UI (Lending, Investments, Family, More; the Summary page is in connect.js). Logic lives in core.js. */
(() => {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const inr = (n, dp = 0) => { const v = Number(n || 0), s = Math.abs(v).toLocaleString("en-IN", {minimumFractionDigits: dp, maximumFractionDigits: dp});
  return (v < 0 && /[1-9]/.test(s) ? "-₹" : "₹") + s; };  // -₹1,200 (not ₹-1,200); never "-₹0"
const short = v => v >= 1e7 ? (v / 1e7).toFixed(1).replace(/\.0$/, "") + "Cr" : v >= 1e5 ? (v / 1e5).toFixed(1).replace(/\.0$/, "") + "L" : v >= 1e3 ? (v / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : String(Math.round(v));
const pct = v => `${(+v).toLocaleString("en-IN", {maximumFractionDigits: 2})}%`;
// Every date on screen, in files and in messages is DD-MM-YYYY (stored as YYYY-MM-DD).
const dmy = x => { if (x instanceof Date) return isNaN(x) ? "" : `${String(x.getDate()).padStart(2, "0")}-${String(x.getMonth() + 1).padStart(2, "0")}-${x.getFullYear()}`;
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(x ?? "")); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(x ?? ""); };
const d8 = s => s ? dmy(s) : "—";
const dayTime = x => { const t = new Date(x); return isNaN(t) ? "" : `${dmy(t)}, ${t.toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit", hour12: true})}`; };
const datesIn = s => String(s ?? "").replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, "$3-$2-$1");  // dates inside a text
const today = MM.todayIso;
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
const tagsOf = s => (s || "").split(",").map(t => t.trim()).filter(Boolean);
const APP_VERSION = "1.14.1";

const S = {
  store: null, persist: null, view: "lending", asof: "", client: null, syncing: false, error: "", errorCode: "", conflicts: [],
  fl: {q: "", status: "open", who: new Set(), owner: "", middleman: "", tags: new Set(), overdue: false, overdueDays: 365, from: "", to: "", sort: "days_unpaid"},
  fi: {q: "", status: "active", owner: "", kind: "", inst: "", holder: "", tags: new Set(), within: "", sort: "maturity_date", by: "institution"},
  ex: null, exPersist: null, exSyncing: false, exError: "", exErrorCode: "", exLeft: 0,
  // Expenses: range and acct (top) drive totals, charts and list; kind (a tapped total), cat, min and q only filter the list.
  fe: {range: "month", from: "", to: "", q: "", cat: "", acct: "", kind: "", min: "", shown: 150},
};
const asof = () => S.asof || today();
const notPast = () => asof() > today() ? asof() : today();  // Summary and the money-taken windows look at today or ahead
const myName = () => S.store.cfg.my_name || "Me";
const familyOn = () => !!(S.store && S.store.cfg.family_url && S.store.cfg.family_token);  // S.store is null until loaded
const members = () => (S.store.cfg.family_members || []);
const memberNames = () => uniq([myName(), ...members().filter(m => m.active).map(m => m.name)]);
const ownerOf = r => r.owner || r.created_by || myName();
const moneyOf = r => { const o = ownerOf(r); return o === "Me" ? "My money" : `${o}'s money`; };  // never "Me's money"

// ------------------------------------------------------------------ toast / sheet
function toast(msg, ms = 2800) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add("hidden"), ms); }
let sheetSubmit = null, sheetFor = null, sheetNext = null;  // which loan/investment the open sheet is about (set via sheetNext before openSheet)
function openSheet(html, onSubmit, onReady) {
  const d = $("sheet"), f = $("sheetForm");
  f.innerHTML = html; sheetSubmit = onSubmit; f.oninput = null; sheetFor = sheetNext; sheetNext = null;
  f.scrollTop = 0;
  // A dialog focuses its first control when it opens, and on iPhone a focused list opens its
  // picker at once. Point the opening focus at the title instead, so nothing opens until tapped.
  const head = f.querySelector("h2") || f;
  head.tabIndex = -1; head.autofocus = true;
  if (!d.open) d.showModal();
  if (document.activeElement !== head) head.focus({preventScroll: true});
  onReady?.(f);
}
const closeSheet = () => $("sheet").open && $("sheet").close();
$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) closeSheet(); });  // tap outside to close
$("sheetForm").addEventListener("submit", async e => {
  const btn = e.submitter;
  if (!btn || btn.value === "cancel") return;
  e.preventDefault();
  if (!sheetSubmit) return closeSheet();
  const fd = Object.fromEntries(new FormData($("sheetForm")));
  const err = $("sheetForm").querySelector(".err");
  if (err) err.textContent = "";
  btn.disabled = true;
  try { await sheetSubmit(fd, btn.value); }
  catch (ex) { if (err) err.textContent = ex.message; else alert(ex.message); }
  finally { btn.disabled = false; }
});
const field = (label, input, cls = "") => `<label class="${cls}">${label}${input}</label>`;
const inp = (name, val = "", attrs = "") => `<input name="${name}" value="${esc(val ?? "")}" ${attrs}>`;
const sel = (name, opts, val) => `<select name="${name}">${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o];
  return `<option value="${esc(v)}"${String(v) === String(val ?? "") ? " selected" : ""}>${esc(l)}</option>`; }).join("")}</select>`;
const dl = (id, items) => `<datalist id="${id}">${uniq(items).map(v => `<option value="${esc(v)}">`).join("")}</datalist>`;
const lock = r => r.private ? " 🔒" : "";
const waiting = r => r.dirty && familyOn() ? " · ⏳" : "";  // saved here, not uploaded to the family sheet yet

// ------------------------------------------------------------------ save + sync
async function commit(fn, okMsg) {
  const res = fn();
  await S.store.save();
  if (okMsg) toast(okMsg);
  render();
  scheduleSync();
  return res;
}
let syncTimer = null;
function scheduleSync(ms = 2500) { if (!familyOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
// A fingerprint of the shared data, to tell after a sync whether anything on screen must change.
const dataSig = () => JSON.stringify(Object.keys(MM.TABLES).map(t => S.store.data[t]));
async function syncNow() {
  if (!familyOn() || S.syncing) return;
  S.syncing = true; renderPill();
  const sig = dataSig();
  try {
    const call = MM.makeClient(S.store.cfg.family_url, S.store.cfg.family_token);
    const rep = await MM.sync(S.store, call);
    S.error = ""; S.errorCode = "";
    if (rep.conflicts.length || rep.errors.length) { S.conflicts = [...rep.conflicts, ...rep.errors, ...S.conflicts].slice(0, 30); toast("⚠ " + (rep.conflicts[0] || rep.errors[0]), 9000); }
  } catch (e) { S.error = e.message; S.errorCode = e.code || "error"; }
  finally {
    S.syncing = false;
    if (dataSig() !== sig) refreshAfterSync(); else renderPill();  // any change at all (new, edited, deleted, conflict): redraw
  }
}
// Redraw the page and any open window about a loan or investment, without disturbing what you are typing.
function refreshAfterSync() {
  const w = $("sheet").open ? sheetFor : null, active = document.activeElement;
  const typing = active && active.matches?.("main input, main textarea") ? {name: active.id, pos: active.selectionStart} : null;
  const y = scrollY;
  render(); scrollTo(0, y);
  if (typing?.name && $(typing.name)) { const el = $(typing.name); el.focus(); try { el.setSelectionRange(typing.pos, typing.pos); } catch (e) {} }
  if (!w) return;
  const row = S.store.data[w.table]?.[w.id];
  if (!row || row.deleted) { closeSheet(); toast(`“${w.label}” was deleted on another device`, 6000); return; }
  if (w.live) { const f = $("sheetForm"), top = f.scrollTop; w.live(); f.scrollTop = top; }  // detail views have nothing typed in them
}
function renderPill() {
  const p = $("syncPill");
  if (S.view === "expenses") { p.textContent = "Private"; p.className = "pill priv"; return; }  // expenses never go to the family sheet
  if (!familyOn()) { p.textContent = "Not shared"; p.className = "pill"; return; }
  const pend = S.store.pendingCount();
  if (S.syncing) { p.textContent = "Syncing…"; p.className = "pill priv"; return; }
  if (S.error) { p.textContent = `${S.errorCode === "offline" ? "Offline" : "Sync problem"}${pend ? ` · ${pend} waiting` : ""}`; p.className = "pill warn"; return; }
  const t = S.store.cfg.family_last_sync ? new Date(S.store.cfg.family_last_sync).toLocaleTimeString("en-IN", {hour: "2-digit", minute: "2-digit"}) : "–";
  p.textContent = `Synced ${t}${pend ? ` · ${pend} waiting` : ""}`; p.className = "pill ok";
}
$("syncPill").onclick = () => S.view === "expenses" ? toast("Your expenses stay private: only your own devices can see them.", 3500)
  : familyOn() ? (syncNow(), toast("Syncing with the family sheet…", 1500)) : go("family");

// ------------------------------------------------------------------ charts
// Chart sections start open; if you close one, the phone remembers that (per page).
const chartsOpen = k => { try { return localStorage.getItem("mm_charts_" + k) !== "0"; } catch (e) { return true; } };
const setChartsOpen = (k, open) => { try { localStorage.setItem("mm_charts_" + k, open ? "1" : "0"); } catch (e) {} };
function colorMap(labels) { const m = {}; uniq(labels).forEach((l, i) => m[l] = i < 7 ? `var(--c${i + 1})` : "var(--rest)"); return m; }
function niceStep(max, ticks = 4) { const raw = max / ticks, p = 10 ** Math.floor(Math.log10(raw || 1)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p; return 10 * p; }
function donut(el, items, centerLabel) {
  items = items.filter(i => i.value > 0);
  if (!items.length) { el.innerHTML = `<div class="sub">Nothing to show.</div>`; return; }
  const R = 66, r = 48, C = 80, tot = items.reduce((s, i) => s + i.value, 0);
  let a0 = -Math.PI / 2, paths = "";
  items.forEach(it => {
    const frac = it.value / tot, a1 = a0 + frac * Math.PI * 2 - (items.length > 1 ? 0.03 : 0), big = a1 - a0 > Math.PI ? 1 : 0, p = (rad, a) => `${C + rad * Math.cos(a)},${C + rad * Math.sin(a)}`;
    paths += frac >= 0.9999 ? `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${it.color}" stroke-width="${R - r}"/>`
      : `<path d="M${p(R, a0)} A${R},${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${big} 0 ${p(r, a0)} Z" fill="${it.color}"/>`;
    a0 += frac * Math.PI * 2;
  });
  el.innerHTML = `<div style="display:flex;gap:14px;align-items:center"><svg viewBox="0 0 160 160" width="130" height="130" style="flex:none">${paths}
    <text x="80" y="76" text-anchor="middle" style="font-size:10.5px">${esc(centerLabel)}</text><text x="80" y="94" text-anchor="middle" style="font-size:15px;font-weight:700;fill:var(--ink)">₹${short(tot)}</text></svg>
    <div class="dleg" style="flex:1;min-width:0">${items.map(i => `<div><i class="sw" style="background:${i.color}"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.label)}</span><span class="v">${(100 * i.value / tot).toFixed(0)}%</span></div>`).join("")}</div></div>`;
}
function columns(el, items, color, label) {
  MMFit(el, () => columns(el, items, color, label));
  if (!items.some(i => i.value)) { el.innerHTML = `<div class="sub">Nothing to show yet.</div>`; return; }
  const W = Math.max(200, el.clientWidth || 320), H = 170, L = 40, R = 4, T = 8, B = 22, ph = H - T - B, max = Math.max(...items.map(i => i.value), 1);
  const step = niceStep(max), top = Math.ceil(max / step) * step, bw = (W - L - R) / items.length, barW = Math.min(26, bw * 0.66), every = Math.ceil(22 / bw), y = v => T + ph * (1 - v / top);
  const gid = "g" + Math.random().toString(36).slice(2, 8);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(label)}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" style="stop-color:${color}"/><stop offset="1" style="stop-color:${color};stop-opacity:.55"/></linearGradient></defs>`;
  for (let v = 0; v <= top + 1e-6; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  items.forEach((it, i) => { const x = L + i * bw + (bw - barW) / 2, h = y(0) - y(it.value), rr = Math.min(4, h);
    if (h > 0) s += `<path d="M${x},${y(0)} V${y(it.value) + rr} Q${x},${y(it.value)} ${x + rr},${y(it.value)} H${x + barW - rr} Q${x + barW},${y(it.value)} ${x + barW},${y(it.value) + rr} V${y(0)} Z" fill="url(#${gid})" class="bc"><title>${esc(it.title || it.label)}: ${inr(it.value)}</title></path>`;
    if (i % every === 0) s += `<text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(it.label)}</text>`; });
  el.innerHTML = s + `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)"/></svg>`;
}
// A tile with a 5th item (k) can be tapped: it then carries data-k, and "pick" when it is the chosen one.
const kpis = (list, pick = "") => `<div class="kpis">${list.map(([l, v, s, c, k], i) => `<div class="kpi${i ? "" : " hero"}${k && k === pick ? " pick" : ""}" style="--k:var(${c})"${k
  ? ` data-k="${k}" role="button" tabindex="0" aria-pressed="${k === pick}"` : ""}><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("")}</div>`;

// ------------------------------------------------------------------ navigation
const TITLES = {expenses: "Expenses", lending: "Lending", investments: "Investments", summary: "Summary", more: "More", family: "Family"};
function go(v) { S.view = v; history.replaceState(null, "", "#" + v); window.scrollTo(0, 0); render(); }
$("tabs").onclick = e => { const b = e.target.closest("button"); if (b?.dataset.v) go(b.dataset.v); };
$("fab").onclick = () => S.view === "investments" ? invSheet() : loanSheet();
function render() {
  if (!S.store) return;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === (S.view === "family" ? "more" : S.view)));  // Family opens from More
  $("title").textContent = TITLES[S.view];
  $("fab").classList.toggle("hidden", !["lending", "investments"].includes(S.view));
  ({expenses: renderExpenses, lending: renderLending, investments: renderInvestments, summary: () => MC.renderSummary($("view"), S.store.summary(notPast())), family: renderFamily, more: renderMore})[S.view]();
  renderPill();
}

// ================================================================== EXPENSES (private: my own Gmail script, never the family sheet)
// Every spending category has its own colour slot; each theme (light and dark) supplies the palette (themes_build.py, CAT_PAL).
const CAT_SLOTS = ["Food & dining", "Groceries", "Shopping", "Rent", "Travel", "Local transport", "Bills & subscriptions",
  "Loans & EMI", "Entertainment", "Health", "Education", "Personal care", "Courier & other", "Small payments to people", "Other"];
const CAT_COLOR = Object.fromEntries(CAT_SLOTS.map((c, i) => [c, `--cat-${i + 1}`]));
const catColor = c => `var(${CAT_COLOR[c] || "--cat-15"})`;
// Spending over time: one bar per day/week/month, stacked by category in the category colours.
function stackedCols(el, items, label) {
  MMFit(el, () => stackedCols(el, items, label));
  if (!items.some(i => i.total)) { el.innerHTML = `<div class="sub">Nothing to show yet.</div>`; return; }
  const W = Math.max(200, el.clientWidth || 320), H = 170, L = 40, R = 4, T = 8, B = 22, ph = H - T - B, max = Math.max(...items.map(i => i.total), 1);
  const step = niceStep(max), top = Math.ceil(max / step) * step, bw = (W - L - R) / items.length, barW = Math.max(3, Math.min(26, bw * 0.66)), every = Math.ceil(22 / bw), y = v => T + ph * (1 - v / top);
  const gid = "s" + Math.random().toString(36).slice(2, 8);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(label)}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient></defs>`;
  for (let v = 0; v <= top + 1e-6; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  const cap = (x, y0, y1, r) => `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y0} Z`;
  items.forEach((it, i) => {
    const x = L + i * bw + (bw - barW) / 2, parts = it.parts.filter(p => p[1] > 0);
    let base = 0;
    parts.forEach(([c, v], j) => {
      const y1 = y(base + v), y0 = y(base), gap = j ? 1.5 : 0, h = y0 - y1 - gap;
      if (h > 0) s += j === parts.length - 1 ? `<path class="seg" d="${cap(x, y0 - gap, y1, Math.min(4, h, barW / 2))}" fill="${catColor(c)}"/>`
        : `<rect class="seg" x="${x}" y="${y1}" width="${barW}" height="${h}" fill="${catColor(c)}"/>`;
      base += v;
    });
    if (base > 0) s += `<path class="sheen" d="${cap(x, y(0), y(base), Math.min(4, y(0) - y(base), barW / 2))}" fill="url(#${gid})"><title>${esc(it.title)}: ${inr(base)}</title></path>`;
    if (i % every === 0) s += `<text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(it.label)}</text>`;
  });
  el.innerHTML = s + `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)"/></svg>`;
}
const EX_RANGES = [["month", "This month"], ["lastmonth", "Last month"], ["3m", "3 months"], ["6m", "6 months"], ["12m", "12 months"], ["all", "All"], ["custom", "Custom"]];
const isoD = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function exRange() {
  const f = S.fe, t = new Date(), y = t.getFullYear(), m = t.getMonth();
  if (f.range === "custom" && f.from && f.to) return [f.from, f.to];
  return {month: [isoD(new Date(y, m, 1)), isoD(t)], lastmonth: [isoD(new Date(y, m - 1, 1)), isoD(new Date(y, m, 0))],
    "3m": [isoD(new Date(y, m - 2, 1)), isoD(t)], "6m": [isoD(new Date(y, m - 5, 1)), isoD(t)],
    "12m": [isoD(new Date(y, m - 11, 1)), isoD(t)]}[f.range] || ["0000-00-00", "9999-99-99"];
}
const shortD = dmy;
function exPrevRange(f, t) {
  if (f.startsWith("0000")) return null;
  const a = new Date(f + "T00:00:00"), b = new Date(t + "T00:00:00"), days = Math.round((b - a) / 864e5) + 1;
  const pe = new Date(a); pe.setDate(pe.getDate() - 1); const ps = new Date(pe); ps.setDate(ps.getDate() - days + 1);
  return [isoD(ps), isoD(pe)];
}
const isSpend = t => t.direction === "debit" && !MM.NON_SPEND.includes(t.category);
const sumAmt = a => a.reduce((s, t) => s + t.amount, 0);
// What each tappable total lists. The totals count only counted payments, so their lists do too.
const exThreshold = () => +S.ex.settings().large_threshold || 10000;
const EX_KINDS = {
  spend: ["Spent", t => !t.ignored && isSpend(t)],
  moved: ["Moved, not spent", t => !t.ignored && t.direction === "debit" && !isSpend(t)],
  in: ["Received", t => !t.ignored && t.direction === "credit"],
  large: [() => `Above ${inr(exThreshold())}`, (t, thr) => !t.ignored && t.direction === "debit" && t.amount > thr],
  off: ["Not counted", t => t.ignored],
};
const exKindName = k => { const n = EX_KINDS[k][0]; return typeof n === "function" ? n() : n; };
/** The list below the charts: the period and account are already applied; this adds the tapped total, category, amount and search. */
function exFiltered(rows) {
  const f = S.fe, q = f.q.trim().toLowerCase(), kt = EX_KINDS[f.kind] ? EX_KINDS[f.kind][1] : null, thr = exThreshold();
  return rows.filter(t => (!kt || kt(t, thr)) && (!f.cat || t.category === f.cat) && (!f.min || t.amount >= +f.min) &&
    (!q || `${t.payee} ${t.vpa} ${t.instrument} ${t.account_name} ${t.amount} ${t.category} ${t.subject}`.toLowerCase().includes(q)));
}
// ------------------------------------------------------------------ accounts and their expected balance
const MARK_WORD = {ok: "matches the bank", est: "worked out", fix: "corrected"};
const CSV_MARK = {ok: "matches the bank", est: "worked out (email states no balance)", fix: "corrected"};  // same words as the laptop's CSV
const diffText = d => `${inr(Math.abs(d), 2)} ${d > 0 ? "more" : "less"} than expected`;
function markText(t) {
  if (t.mark === "ok" && t.by === "you") return "You set this balance, and it is the one expected.";
  if (t.mark === "ok") return "The bank's email states this balance, and it is the one expected.";
  if (t.mark === "est") return t.parser === "manual" ? "Worked out from the last known balance (a payment you added)." : "Worked out from the last known balance: this email states no balance.";
  if (t.mark === "fix" && t.by === "email") return `The bank's email states this balance: ${diffText(t.diff)}. The app now uses the bank's figure.`;
  if (t.mark === "fix") return `Your balance update here: ${diffText(t.diff)}. Later payments are worked out from your figure.`;
  return "";
}
const markDot = t => t.mark ? `<i class="bm ${t.mark}" role="img" aria-label="${esc(MARK_WORD[t.mark])}"></i>` : "";
const balWord = a => a.kind === "card" ? "Available limit" : "Balance";
const stampText = dayTime;
const mainAccounts = accts => accts.filter(a => !a.part_of);
function accountsBlock(accts) {
  const main = mainAccounts(accts); if (!main.length) return "";
  const unset = main.filter(a => a.balance === null).length;
  return `<div class="dhead"><span>Accounts</span><span>${unset ? `${unset} to set` : ""}</span></div><div class="grp" id="eAccts">${main.map(a => `<button class="txr" data-acct="${esc(a.id)}">
      <i class="av" style="--a:${a.kind === "card" ? "var(--c4)" : "var(--c7)"}">${a.kind === "card" ? "▭" : "₹"}</i>
      <span class="mid"><span class="p">${esc(a.name)}</span><span class="sub">${esc(balWord(a))} now${a.members.length ? " · + " + a.members.map(m => esc(m.name)).join(", ") : ""}${S.fe.acct === a.id ? ' · <span class="badge blue">showing only this</span>' : ""}</span></span>
      ${a.balance === null ? `<span class="badge amber">Set balance</span>` : `<span class="acb">${inr(a.balance, 2)}</span>`}</button>`).join("")}</div>
    ${main.length > 1 ? `<p class="hint" style="margin:6px 4px 0">Tap an account to set its balance, rename it, or combine it with another (e.g. a bank account and its debit card).</p>` : ""}
    <div class="bmkey"><span><i class="bm ok"></i>matches the bank's email</span><span><i class="bm est"></i>worked out</span><span><i class="bm fix"></i>corrected</span></div>`;
}
function accountSheet(id) {
  const accts = S.ex.accounts(), a = accts.find(x => x.id === id); if (!a) return;
  // Combining: another account (with nothing combined into it) joins this one; this one keeps its name and balance.
  const parts = accts.filter(x => x.part_of === id), cands = accts.filter(x => !x.part_of && x.id !== id && !x.members.length);
  openSheet(`<h2>${esc(a.name)}</h2>
    <div class="txtop"><b>${a.balance === null ? "Not set yet" : inr(a.balance, 2)}</b><span>${esc(balWord(a))} the app expects now</span></div>
    <div class="facts"><div><span>In the bank's emails</span><b>${esc(a.label)}</b></div><div><span>Payments</span><b>${a.count}</b></div>
      <div><span>${a.updates.length ? "You last set it" : "Comes from"}</span><b>${a.updates.length ? esc(stampText(a.updates[0].at)) : a.balance === null ? "nothing yet" : "the bank's emails"}</b></div></div>
    <div class="sect"><div class="fields">${field(`${esc(balWord(a))} your bank shows now (₹)`, inp("amount", "", 'inputmode="decimal" autocomplete="off" placeholder="e.g. 25,000.50"'), "full")}</div>
      <p class="hint" id="balDiff">Later payments work from this figure; earlier ones keep their balances.</p></div>
    <div class="sect"><div class="fields">${field("Name", inp("name", a.alias, `maxlength="40" placeholder="${esc(a.label)}"`), "full")}</div></div>
    ${cands.length ? `<div class="sect"><div class="fields">${field("Combine another account into this one", sel("to", [["", "No, keep separate"], ...cands.map(x => [x.id, x.name])], ""), "full")}</div>
      <p class="hint">For example this bank account's debit card: both then share one balance.</p></div>` : ""}
    ${parts.map(x => `<div class="hist-e lrow"><span>Combined into this: <b>${esc(x.name)}</b></span><button value="unlink:${esc(x.id)}" class="btn sm" formnovalidate>Separate</button></div>`).join("")}
    ${a.updates.length ? `<div class="sect"><h3>Balances you set</h3>${a.updates.map(u => `<div class="hist-e lrow">
      <span><b>${inr(u.amount, 2)}</b> · ${esc(stampText(u.at))}<div class="ch">${u.mark ? `<i class="bm ${u.mark}" style="margin:0 6px 0 2px"></i>${u.mark === "ok" ? "as expected" : esc(diffText(u.diff))}` : "first balance"}</div></span>
      <button value="del:${esc(u.at)}" class="btn sm" formnovalidate>Delete</button></div>`).join("")}</div>` : ""}
    <div class="pair"><button value="only" class="btn" formnovalidate>${S.fe.acct === id ? "Show all accounts" : "Show only this account's payments"}</button></div>
    <div class="err"></div>
    <div class="foot"><button value="cancel" class="btn" formnovalidate>Close</button><button value="save" class="btn primary">Save</button></div>`,
    async (fd, act) => {
      if (act === "only") { S.fe.acct = S.fe.acct === id ? "" : id; S.fe.shown = 150; closeSheet(); return render(); }
      if (act.startsWith("del:")) {
        if (!confirm("Delete this balance update? Payments after it will be worked out from the one before.")) return;
        await exCommit(() => S.ex.deleteBalance(id, act.slice(4)), "Balance update deleted"); return accountSheet(id);
      }
      if (act.startsWith("unlink:")) { await exCommit(() => S.ex.linkAccount(act.slice(7), ""), "Separated"); return accountSheet(id); }
      // One Save for everything changed here.
      if (String(fd.amount || "").trim()) {
        if (a.part_of) throw new Error("Update the balance on the account it is part of");
        await exCommit(() => S.ex.addBalance(id, fd.amount), `${a.name}: balance saved`);
        $("sheetForm").elements.amount.value = "";  // saved: not again if a later step stops
      }
      if ((fd.name || "").trim() !== a.alias) await exCommit(() => S.ex.setAlias(id, fd.name || ""), "Name saved");
      if (fd.to) {
        const b = cands.find(x => x.id === fd.to);
        if (!b || !confirm(`Combine ${b.name} into ${a.name}?\n\n${a.name} keeps its name and balance, and payments from ${b.name} count towards it. You can separate them again here.`)) return;
        await exCommit(() => S.ex.linkAccount(fd.to, id), "Combined");
      }
      closeSheet();
    },
    f => { const amt = f.elements.amount; amt.oninput = () => {
      const v = Number(amt.value.replace(/,/g, "")), h = $("balDiff");
      if (a.balance === null || amt.value.trim() === "" || isNaN(v)) return;
      h.textContent = Math.round(v * 100) === Math.round(a.balance * 100) ? "Same as the app expected." : `${diffText(v - a.balance)}: payments after now will be worked out from your figure.`; }; });
}
function renderExpenses() {
  const ex = S.ex;
  if (!ex.linked()) return renderExpenseSetup();
  const accts = ex.accounts();
  if (S.fe.acct && !accts.some(a => a.id === S.fe.acct && !a.part_of)) S.fe.acct = "";  // joined into another meanwhile
  const inAcct = t => !S.fe.acct || t.account === S.fe.acct;  // the account filter applies to the totals too, as on the laptop
  const [from, to] = exRange(), all = ex.list(from, to).filter(inAcct), live = all.filter(t => !t.ignored), st = ex.settings();
  const spend = live.filter(isSpend), moved = live.filter(t => t.direction === "debit" && !isSpend(t)), credits = live.filter(t => t.direction === "credit");
  const thr = +st.large_threshold || 10000, large = live.filter(t => t.direction === "debit" && t.amount > thr), total = sumAmt(spend);
  const pr = exPrevRange(from, to), first = ex.firstDate();
  let vs = "";
  if (pr && first && pr[0] >= first) { const prev = sumAmt(ex.list(pr[0], pr[1]).filter(t => inAcct(t) && !t.ignored && isSpend(t)));
    if (prev > 0) { const d = (total - prev) / prev * 100; vs = ` · ${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}% vs before`; } }
  const lastD = to.startsWith("9999") || to > today() ? today() : to, firstD = from.startsWith("0000") ? (first || today()) : from;
  const days = Math.max(1, Math.round((new Date(lastD) - new Date(firstD)) / 864e5) + 1);
  if (!EX_KINDS[S.fe.kind]) S.fe.kind = "";
  const rows = exFiltered(all), nf = [S.fe.cat, S.fe.min].filter(Boolean).length;
  const shown = rows.slice(0, S.fe.shown), skipped = Object.keys(ex.skipped).length, off = all.filter(t => t.ignored);
  const days8 = {}; shown.forEach(t => { (days8[t.date] ||= []).push(t); });
  const list = Object.entries(days8).map(([d, ts]) => { const sp = sumAmt(ts.filter(t => !t.ignored && isSpend(t)));
    return `<div class="dhead"><span>${dayLabel(d)}</span><span>${sp ? inr(sp) : ""}</span></div><div class="grp">${ts.map(txRow).join("")}</div>`; }).join("");
  const main = mainAccounts(accts);
  const chip = (id, label) => ` · <button type="button" class="tag sm on" id="${id}" aria-label="Remove filter: ${esc(label)}">${esc(label)} ✕</button>`;
  const nChips = [S.fe.kind, S.fe.cat, S.fe.min, S.fe.q.trim()].filter(Boolean).length;
  const [sumLabel, sumVal] = S.fe.kind ? ["total", sumAmt(rows)] : ["spent", sumAmt(rows.filter(t => !t.ignored && isSpend(t)))];
  $("view").innerHTML = `${exStatusLine()}
    <div class="seg" id="exRange" aria-label="Period">${EX_RANGES.map(([v, l]) => `<button data-v="${v}" class="${S.fe.range === v ? "on" : ""}">${
      v === "custom" && S.fe.range === "custom" ? `${shortD(from)} – ${shortD(to)}` : l}</button>`).join("")}</div>
    ${main.length ? `<div class="bar topacct"><select id="eAcct" aria-label="Account">${[["", "All accounts"], ...main.map(a => [a.id, a.name])]
      .map(([v, l]) => `<option value="${esc(v)}"${v === S.fe.acct ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>` : ""}
    ${accountsBlock(accts)}
    ${kpis([["Spent", inr(total), `${spend.length} payments${vs}`, "--c1", "spend"],
      [days > 62 ? "Average per month" : "Average per day", inr(days > 62 ? total / (days / 30.44) : total / days), `${days} days`, "--c7"],
      ["Moved, not spent", inr(sumAmt(moved)), "card bills, transfers, investing", "--c4", "moved"],
      ["Received", inr(sumAmt(credits)), `${credits.length} credits`, "--c3", "in"],
      [`Above ${inr(thr)}`, String(large.length), inr(sumAmt(large)), "--c2", "large"],
      ["Not counted", String(off.length), off.length ? `${inr(sumAmt(off))} left out of totals` : "left out of all totals", "--c8", "off"]], S.fe.kind)}
    <p class="sub kpihint">Tap a total to list only those payments.</p>
    <details class="card charts" ${chartsOpen("E") ? "open" : ""} id="eCharts"><summary>Charts <span class="chev">▾</span></summary><div class="cbody">
      <div class="ctitle">Spending per ${days <= 45 ? "day" : days <= 200 ? "week" : "month"}</div><div id="eCol"></div>
      <div class="cgrid"><div><div class="ctitle">By category · tap to list</div><div id="eCats"></div></div>
      <div><div class="ctitle">Top payees · tap to list</div><div id="ePay"></div></div></div></div></details>
    <div class="bar" id="eBar"><input type="search" id="eq" placeholder="Search" aria-label="Search payee, amount, account or category" title="Search payee, amount, account or category" value="${esc(S.fe.q)}">
      <button class="btn" id="eFilt">Filters${nf ? `<span class="badge-n">${nf}</span>` : ""}</button>
      <button class="btn primary" id="eAdd" aria-label="Add a payment by hand" title="Add a payment whose bank email never came">+ Add</button></div>
    <div class="totals"><span class="chips">${rows.length} shown${S.fe.kind ? chip("eClrK", exKindName(S.fe.kind)) : ""}${S.fe.cat ? chip("eClr", S.fe.cat) : ""}${
      S.fe.min ? chip("eClrM", `≥ ${inr(+S.fe.min)}`) : ""}${S.fe.q.trim() ? chip("eClrQ", `“${S.fe.q.trim()}”`) : ""}${nChips > 1 ? ` · <a href="#" id="eClrAll">Clear all</a>` : ""}</span>
      <span>${sumLabel} <b>${inr(sumVal)}</b></span></div>
    <div id="eList">${list || (Object.keys(ex.tx).length ? `<div class="empty"><b>Nothing here</b>Try another period or clear the filters.</div>`
      : `<div class="empty"><b>No transactions yet</b>${S.exSyncing ? "Reading your bank emails…" : "Tap the status above to read your bank emails."}</div>`)}</div>
    ${rows.length > S.fe.shown ? `<button class="btn" id="eMore" style="width:100%">Show more (${rows.length - S.fe.shown} left)</button>` : ""}
    <div class="sub" style="margin:14px 4px">${skipped ? `<a href="#" id="eSkip">${skipped} bank email(s) had an amount but no payment</a> (OTPs, statements, failed payments…). ` : ""}
      ${exportLink()}</div>`;
  exCharts(spend, firstD, lastD, days);
  $("exStatus").onclick = () => { if (!S.exSyncing) exSyncNow(); };
  $("eCharts").ontoggle = e => setChartsOpen("E", e.target.open);
  const seg = $("exRange"), onB = seg.querySelector(".on");  // keep the chosen period in view in the scrolling tabs
  if (onB) seg.scrollLeft = Math.max(0, onB.offsetLeft - (seg.clientWidth - onB.offsetWidth) / 2);
  seg.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.v === "custom") return exCustomSheet();
    S.fe.range = b.dataset.v; S.fe.shown = 150; render(); };
  if ($("eAcct")) $("eAcct").onchange = e => { S.fe.acct = e.target.value; S.fe.shown = 150; render(); };
  const toList = () => $("eBar").scrollIntoView({behavior: "smooth", block: "start"});
  document.querySelectorAll(".kpis .kpi[data-k]").forEach(el => {
    const pick = () => { S.fe.kind = S.fe.kind === el.dataset.k ? "" : el.dataset.k; S.fe.shown = 150; render(); if (S.fe.kind) toList(); };
    el.onclick = pick; el.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } };
  });
  $("eq").oninput = e => { S.fe.q = e.target.value; S.fe.shown = 150; const pos = e.target.selectionStart; renderExpenses(); const q = $("eq"); q.focus(); q.setSelectionRange(pos, pos); };
  $("eFilt").onclick = exFilterSheet;
  $("eAdd").onclick = () => manualSheet(null);
  const clr = (id, fn) => { if ($(id)) $(id).onclick = e => { e.preventDefault(); fn(); S.fe.shown = 150; render(); }; };
  clr("eClrK", () => { S.fe.kind = ""; }); clr("eClr", () => { S.fe.cat = ""; }); clr("eClrM", () => { S.fe.min = ""; }); clr("eClrQ", () => { S.fe.q = ""; });
  clr("eClrAll", () => Object.assign(S.fe, {kind: "", cat: "", min: "", q: ""}));
  document.querySelectorAll("#eAccts [data-acct]").forEach(b => b.onclick = () => accountSheet(b.dataset.acct));
  if ($("eMore")) $("eMore").onclick = () => { S.fe.shown += 300; renderExpenses(); };
  if ($("eSkip")) $("eSkip").onclick = e => { e.preventDefault(); skippedSheet(); };
  if ($("eCsv")) $("eCsv").onclick = e => { e.preventDefault(); shareCsv(`expenses_${from.startsWith("0000") ? "all" : dmy(from) + "_to_" + dmy(to)}.csv`,
    ["Date", "Time (email received)", "Payee", "Amount", "Type", "Category", "Account", "Paid from/to", "Counted", "Expected balance after", "Balance check"],
    rows.filter(t => !isBalRow(t)).reverse().map(t => [t.date, txTime(t, true), t.payee, t.amount.toFixed(2), t.direction, t.category, t.account_name, t.instrument, t.ignored ? "no" : "yes",
      t.bal === null ? "" : t.bal.toFixed(2), CSV_MARK[t.mark] || ""])); };
  document.querySelectorAll("#eList [data-tx]").forEach(b => b.onclick = () => txSheet(b.dataset.tx));
}
const exportLink = () => `<a href="#" id="eCsv">Export these as CSV</a>`;
function exStatusLine() {
  const c = S.ex.cfg, t = c.exp_last_sync ? dayTime(c.exp_last_sync) : "never";
  const msg = S.exSyncing ? `Reading bank emails…${S.exLeft ? ` ${S.exLeft} left` : ""}` : S.exError ? esc(S.exError) : `Up to date · ${t}`;
  return `<button class="status ${S.exSyncing ? "busy" : S.exError ? "warn" : ""}" id="exStatus" type="button"><span>${msg}</span>${S.exSyncing ? "" : ` <span class="sub">Tap to refresh</span>`}</button>`;
}
function dayLabel(d) {
  const t = today(), y = new Date(); y.setDate(y.getDate() - 1);
  return d === t ? "Today" : d === isoD(y) ? "Yesterday" : `${new Date(d + "T00:00:00").toLocaleDateString("en-IN", {weekday: "short"})}, ${dmy(d)}`;
}
const initials = s => (String(s || "?").replace(/[^A-Za-z0-9\s]/g, " ").trim().split(/\s+/).filter(w => !/^(mr|mrs|ms|dr|www|com|the)$/i.test(w)).slice(0, 2).map(w => w[0]).join("") || "₹").toUpperCase();
const avColor = s => `var(--c${[...String(s || "")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 8 + 1})`;
// When the bank's email arrived: "9:24 pm", or with its own date if that is not the payment's date.
function txTime(t, csv) {
  const d = t.received_at ? new Date(t.received_at) : null; if (!d || isNaN(d)) return "";
  const same = isoD(d) === t.date;
  if (csv) { const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; return same ? hm : `${dmy(d)} ${hm}`; }
  const tm = d.toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit", hour12: true});
  return same ? tm : `email ${dmy(d)}, ${tm}`;
}
const isBalRow = t => t.direction === "balance";
function txRow(t) {
  if (isBalRow(t)) return `<button class="txr balrow" data-tx="${esc(t.id)}">
    <i class="av" style="--a:var(--c7)">₹</i>
    <span class="mid"><span class="p">${esc(t.payee)}</span><span class="sub">${txTime(t) ? esc(txTime(t)) + " · " : ""}balance check · ${esc(t.account_name || t.instrument)}</span></span>
    <span class="rt"><span class="amt sub">no payment</span>${t.bal === null || t.bal === undefined ? "" : `<span class="bal">${inr(t.bal, t.bal % 1 ? 2 : 0)}${markDot(t)}</span>`}</span></button>`;
  const waiting = S.ex.edits["payee_cat|" + t.payee.toLowerCase()]?.dirty || S.ex.edits["ignore_tx|" + t.id]?.dirty || S.ex.edits["manual_tx|" + t.id]?.dirty;
  return `<button class="txr ${t.ignored ? "off" : ""}" data-tx="${esc(t.id)}">
    <i class="av" style="--a:${t.direction === "credit" ? "var(--good)" : CAT_COLOR[t.category] ? catColor(t.category) : "var(--ink-2)"}">${esc(initials(t.payee))}</i>
    <span class="mid"><span class="p">${esc(t.payee)}</span><span class="sub">${txTime(t) ? esc(txTime(t)) + " · " : ""}${esc(t.category)} · ${esc(t.account_name || t.instrument || (t.parser === "manual" ? "no account" : ""))}${t.parser === "generic" ? ' · <span class="badge amber">please check</span>' : ""}${t.parser === "manual" ? ' · <span class="badge blue">added by you</span>' : ""}${t.ignored ? ' · <span class="badge grey">not counted</span>' : ""}${waiting ? " · ⏳" : ""}</span></span>
    <span class="rt"><span class="amt ${t.direction === "credit" ? "in" : ""}">${t.direction === "credit" ? "+" : ""}${inr(t.amount, t.amount % 1 ? 2 : 0)}</span>
      ${t.bal === null || t.bal === undefined ? "" : `<span class="bal" title="Expected balance after this payment">${inr(t.bal, t.bal % 1 ? 2 : 0)}${markDot(t)}</span>`}</span></button>`;
}
function exCharts(spend, first, last, days) {
  const unit = days <= 45 ? "day" : days <= 200 ? "week" : "month";
  const weekStart = s => { const x = new Date(s + "T00:00:00"); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return isoD(x); };
  const keyOf = s => unit === "month" ? s.slice(0, 7) : unit === "week" ? weekStart(s) : s;
  const buckets = [], cur = new Date((unit === "week" ? weekStart(first) : first) + "T00:00:00"), end = new Date(last + "T00:00:00");
  if (unit === "month") cur.setDate(1);
  while (cur <= end && buckets.length < 400) { buckets.push(unit === "month" ? isoD(cur).slice(0, 7) : isoD(cur)); if (unit === "month") cur.setMonth(cur.getMonth() + 1); else cur.setDate(cur.getDate() + (unit === "week" ? 7 : 1)); }
  const by = Object.fromEntries(buckets.map(k => [k, {}]));
  spend.forEach(t => { const k = keyOf(t.date), c = CAT_COLOR[t.category] ? t.category : "Other"; if (k in by) by[k][c] = (by[k][c] || 0) + t.amount; });
  const lab = k => { const d = new Date((unit === "month" ? k + "-01" : k) + "T00:00:00");
    return unit === "month" ? d.toLocaleDateString("en-IN", {month: "narrow"}) : String(d.getDate()); };
  const long = k => { const d = new Date((unit === "month" ? k + "-01" : k) + "T00:00:00");
    return unit === "month" ? d.toLocaleDateString("en-IN", {month: "long", year: "numeric"}) : (unit === "week" ? "Week of " : "") + dmy(d); };
  stackedCols($("eCol"), buckets.map(k => ({label: lab(k), title: long(k), parts: CAT_SLOTS.map(c => [c, by[k][c] || 0]),
    total: Object.values(by[k]).reduce((a, b) => a + b, 0)})), "Spending over time, by category");
  const cats = {}; spend.forEach(t => { const c = cats[t.category] ||= {n: 0, s: 0}; c.n++; c.s += t.amount; });
  const cl = Object.entries(cats).sort((a, b) => b[1].s - a[1].s), max = cl.length ? cl[0][1].s : 1, tot = sumAmt(spend) || 1;
  $("eCats").innerHTML = cl.length ? cl.map(([c, v]) => `<button class="crow ${S.fe.cat === c ? "sel" : ""}" data-c="${esc(c)}"><span class="sw" style="background:${catColor(c)}"></span>
      <span class="nm">${esc(c)} <span class="sub">${v.n}</span></span><span class="trk"><span style="width:${Math.max(1, 100 * v.s / max)}%;--cc:${catColor(c)}"></span></span>
      <span class="v">${inr(v.s)}<span class="sub"> ${(100 * v.s / tot).toFixed(0)}%</span></span></button>`).join("") : `<div class="sub">No spending in this period.</div>`;
  const toList = () => $("eBar")?.scrollIntoView({behavior: "smooth", block: "start"});
  $("eCats").querySelectorAll(".crow").forEach(b => b.onclick = () => { S.fe.cat = S.fe.cat === b.dataset.c ? "" : b.dataset.c; S.fe.shown = 150; render(); if (S.fe.cat) toList(); });
  const pay = {}; spend.forEach(t => { const p = pay[t.payee] ||= {n: 0, s: 0, c: t.category}; p.n++; p.s += t.amount; });
  const pl = Object.entries(pay).sort((a, b) => b[1].s - a[1].s).slice(0, 8), pm = pl.length ? pl[0][1].s : 1;
  $("ePay").innerHTML = pl.map(([p, v]) => `<button class="crow" data-p="${esc(p)}"><span class="nm">${esc(p)} <span class="sub">${v.n}×</span></span>
    <span class="trk"><span style="width:${Math.max(1, 100 * v.s / pm)}%;--cc:${catColor(v.c)}"></span></span><span class="v">${inr(v.s)}</span></button>`).join("") || `<div class="sub">No spending in this period.</div>`;
  $("ePay").querySelectorAll(".crow").forEach(b => b.onclick = () => { S.fe.q = b.dataset.p; S.fe.shown = 150; render(); toList(); });
}
function txSheet(id) {
  const t = S.ex.list().find(x => x.id === id); if (!t) return;
  const same = S.ex.allTx().filter(x => (x.payee || "").toLowerCase() === t.payee.toLowerCase()).length, bal = isBalRow(t), manual = t.parser === "manual";
  const a = t.account ? S.ex.accounts().find(x => x.id === t.account) : null, at = MM.txStamp(t), mine = a && a.updates.some(u => u.at === at);
  const gmail = MM.gmailLink(t.message_id), when = txTime(t), sameTime = S.ex.list().filter(x => x.account === t.account && MM.txStamp(x) === at).length - 1;
  const fact = (k, v) => v ? `<div><span>${k}</span><b>${v}</b></div>` : "";
  const balHint = "Only if it differs from your bank: enter what the bank showed then. Later payments follow it." +
    (sameTime > 0 ? ` ${sameTime} other payment${sameTime === 1 ? " has" : "s have"} the same time, so it applies after all of them.` : "");
  openSheet(`<h2>${esc(t.payee)}</h2>
    <div class="txtop"><b${t.direction === "credit" ? ' style="color:var(--good)"' : ""}>${bal ? "Balance alert" : (t.direction === "credit" ? "+" : "") + inr(t.amount, 2)}</b>
      <span>${esc(d8(t.date))}${when ? `, ${esc(when)}` : ""}</span></div>
    <div class="facts">
      ${fact(bal ? "Account" : t.direction === "credit" ? "Paid into" : "Paid from", esc(t.account_name || t.instrument || "No account"))}
      ${fact("In the bank's email", t.account_name && t.account_name !== t.instrument ? esc(t.instrument) : "")}
      ${fact("UPI ID", esc(t.vpa))}
      ${bal ? "" : fact("In your totals", t.ignored ? "Not counted" : "Counted")}
      ${manual ? fact("Source", "Added by you") : ""}${t.parser === "generic" ? fact("Please check", "The amount was read with the general rule") : ""}</div>
    ${a ? `<div class="sect"><h3><span>${esc(balWord(a))} after this</span><b>${t.bal === null ? "Not known yet" : inr(t.bal, 2)}${markDot(t)}</b></h3>
      ${t.bal === null ? "" : `<p class="hint" style="margin:-4px 0 10px">${esc(markText(t))}</p>`}
      <div class="fields">${field("Correct it (₹)", inp("amount", "", 'inputmode="decimal" autocomplete="off" placeholder="e.g. 25,000.50"'), "full")}</div>
      <p class="hint" id="aftDiff">${esc(balHint)}</p>
      ${mine ? `<div class="pair"><button value="unset" class="btn end" formnovalidate>Remove the balance I set</button></div>` : ""}</div>` : ""}
    ${bal ? "" : `<div class="sect"><div class="fields">${field("Category", sel("category", MM.EXP_CATEGORIES, t.category), "full")}</div>
      ${same > 1 ? `<p class="hint">Applies to all ${same} payments to this payee.</p>` : ""}
      <div class="pair">${t.ignored
        ? `<button value="count1" class="btn" formnovalidate>Count this one</button>${same > 1 ? `<button value="countall" class="btn" formnovalidate>Count all ${same}</button>` : ""}`
        : `<button value="off1" class="btn" formnovalidate>Don't count this one</button>${same > 1 ? `<button value="offall" class="btn" formnovalidate>Don't count all ${same}</button>` : ""}`}</div></div>`}
    ${manual ? `<div class="sect"><div class="pair"><button value="edit" class="btn" formnovalidate>Edit payment</button><button value="del" class="btn danger" formnovalidate>Delete</button></div></div>`
      : `<div class="sect"><h3>Bank email</h3>${t.subject ? `<p class="hint" style="margin:-4px 0 0">${esc(t.subject)}</p>` : ""}
        <div class="pair"><button value="mail" class="btn" formnovalidate>Read it here</button>${gmail ? `<a class="btn" href="${esc(gmail)}" target="_blank" rel="noopener noreferrer">Open in Gmail</a>` : ""}</div></div>`}
    <div class="err"></div>
    <div class="foot"><button value="cancel" class="btn" formnovalidate>Close</button>${bal && !a ? "" : `<button value="save" class="btn primary">Save</button>`}</div>`,
    async (fd, act) => {
      if (act === "mail") return mailSheet(t);
      if (act === "edit") return manualSheet(t);
      if (act === "del") {
        if (!confirm(`Delete "${t.payee}" (${inr(t.amount, 2)})? It was added by hand; this removes it from every device.`)) return;
        await exCommit(() => S.ex.deleteManual(t.id), "Payment deleted"); return closeSheet();
      }
      if (act === "unset") { await exCommit(() => S.ex.deleteBalance(a.id, at), "Your balance removed"); return closeSheet(); }
      if (act === "save") {  // one Save for the balance and the category
        if (String(fd.amount || "").trim()) await exCommit(() => S.ex.setBalanceAfter(t.id, fd.amount), `${a.name}: balance saved`);
        if (fd.category && fd.category !== t.category) await exCommit(() => S.ex.setPayeeCategory(t.payee, fd.category), `${t.payee}: ${fd.category}`);
        return closeSheet();
      }
      const map = {off1: [true, false], offall: [true, true], count1: [false, false], countall: [false, true]}[act];
      if (map) { await exCommit(() => S.ex.setIgnored(t.id, map[0], map[1]), map[0] ? "Left out of totals" : "Counted again"); closeSheet(); }
    },
    f => { const amt = f.elements.amount; if (!amt) return; amt.oninput = () => {
      const v = Number(amt.value.replace(/,/g, "")), h = $("aftDiff");
      h.textContent = t.bal === null || amt.value.trim() === "" || isNaN(v) ? balHint : Math.round(v * 100) === Math.round(t.bal * 100)
        ? "Same as the app worked out." : `${diffText(v - t.bal)}. Later payments will be worked out from your figure.`; }; });
}
/** The bank email behind one payment, read again from Gmail through my private script (nothing of it is stored). */
async function mailSheet(t) {
  const back = `<button value="back" class="btn" formnovalidate>Back</button>`, onAct = async (fd, act) => { if (act === "back") txSheet(t.id); };
  openSheet(`<h2>The bank's email</h2><p class="hint">Reading it from Gmail…</p><div class="acts">${back}<button value="cancel" class="btn" formnovalidate>Close</button></div>`, onAct);
  let m = null, err = "";
  try {
    if (!S.ex.linked()) throw new Error("Link your private expenses sheet first");
    m = (await MM.makeClient(S.ex.cfg.exp_url, S.ex.cfg.exp_token, undefined, "expenses sheet")("mail", {id: t.id, message_id: t.message_id || ""})).mail || {};
  } catch (e) { err = e.code === "offline" ? "You're offline. Try again when connected." : e.message; }
  if (!$("sheet").open) return;
  const gmail = MM.gmailLink(t.message_id || (m && m.message_id));
  openSheet(`<h2>The bank's email</h2>
    ${err ? `<p class="err">${esc(err)}</p>` : `<div class="mailhead"><span>Subject</span><b>${esc(m.subject)}</b><span>From</span><span>${esc(m.from)}</span>${m.date ? `<span>Received</span><span>${esc(m.date)}</span>` : ""}</div>
      <pre class="mailtext">${esc(m.text || "(no text in this email)")}</pre>`}
    ${gmail ? `<div class="pair"><a class="btn" href="${esc(gmail)}" target="_blank" rel="noopener noreferrer">Open in Gmail</a></div>` : ""}
    <div class="foot">${back}<button value="cancel" class="btn primary" formnovalidate>Close</button></div>`, onAct);
}
/** Add a payment by hand (or change one added by hand): only the amount is needed; the rest is filled in. */
function manualSheet(t) {
  const now = new Date(), pad = n => String(n).padStart(2, "0"), when = t && t.received_at ? new Date(t.received_at) : null;
  const accts = S.ex.accounts().slice().sort((x, y) => (x.part_of ? 1 : 0) - (y.part_of ? 1 : 0)), byId = Object.fromEntries(accts.map(a => [a.id, a]));
  const busiest = accts.filter(a => !a.part_of).sort((x, y) => y.count - x.count)[0];
  const cur = t ? ((accts.find(a => a.label === t.instrument) || {}).id || "") : (S.fe.acct || (busiest || {}).id || "");
  openSheet(`<h2>${t ? "Change this payment" : "Add a payment"}</h2>
    <p class="hint">For a payment whose bank email never came. It counts like any other payment and syncs to your laptop.</p>
    <div class="fields">
      ${field("Amount (₹)", inp("amount", t ? String(t.amount) : "", 'inputmode="decimal" autocomplete="off" required placeholder="e.g. 450"'))}
      ${field("Money", sel("direction", [["debit", "Spent"], ["credit", "Received"]], t ? t.direction : "debit"))}
      ${field("Paid to / received from (optional)", inp("payee", t && t.payee !== "Added by hand" ? t.payee : "", 'maxlength="60" autocomplete="off" placeholder="e.g. Vegetable shop"'), "full")}
      ${field("Account", sel("account", [...accts.map(a => [a.id, a.part_of ? `${a.name} (in ${(byId[a.part_of] || {}).name || ""})` : a.name]), ["", "No account"]], cur), "full")}
      ${field("Date", inp("date", t ? t.date : today(), `type="date" required max="${today()}"`))}
      ${field("Time (optional)", inp("time", when ? `${pad(when.getHours())}:${pad(when.getMinutes())}` : t ? "" : `${pad(now.getHours())}:${pad(now.getMinutes())}`, 'type="time"'))}
    </div><div class="err"></div>
    <div class="foot"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="save" class="btn primary">${t ? "Save" : "Add payment"}</button></div>`,
    async fd => {
      await exCommit(() => S.ex.saveManual(fd, t ? t.id : ""), t ? "Payment saved" : "Payment added");
      closeSheet();
    },
    f => { if (!t) setTimeout(() => f.elements.amount?.focus(), 50); });
}
async function exCommit(fn, msg) { fn(); await S.ex.save(); if (msg) toast(msg); render(); scheduleExSync(); }
/** Filters for the list only (totals and charts keep showing the whole period and account). */
function exFilterSheet() {
  const f = S.fe;
  openSheet(`<h2>Filter the list</h2><div class="fields">
    ${field("Category", sel("cat", [["", "All categories"], ...MM.EXP_CATEGORIES], f.cat), "full")}${field("Amount at least (₹)", inp("min", f.min, 'inputmode="decimal" autocomplete="off"'), "full")}</div>
    <p class="hint">These narrow the list only. The totals and charts follow the period and account at the top; tap a total to list just those payments.</p>
    <div class="err"></div>
    <div class="acts"><button value="clear" class="btn" formnovalidate>Clear</button><button value="ok" class="btn primary grow">Show results</button></div>`,
    async (fd, act) => {
      if (act === "clear") Object.assign(f, {cat: "", min: ""});
      else {
        const min = String(fd.min || "").replace(/,/g, "").trim();
        if (min && !(+min >= 0)) throw new Error("Enter the amount as a number");
        Object.assign(f, {cat: fd.cat, min});
      }
      f.shown = 150; closeSheet(); render();
    });
}
/** Your own period: drives the totals, charts and list, like the other period tabs. */
function exCustomSheet() {
  const f = S.fe, [a, b] = exRange();
  openSheet(`<h2>Custom period</h2><div class="fields">
    ${field("From", inp("from", f.range === "custom" ? f.from : a.startsWith("0000") ? "" : a, 'type="date" required'))}
    ${field("To", inp("to", f.range === "custom" ? f.to : b.startsWith("9999") ? today() : b, 'type="date" required'))}</div>
    <div class="err"></div>
    <div class="acts"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="ok" class="btn primary grow">Show this period</button></div>`,
    async fd => {
      if (!fd.from || !fd.to) throw new Error("Pick both dates");
      if (fd.from > fd.to) throw new Error("From must be before To");
      Object.assign(f, {range: "custom", from: fd.from, to: fd.to, shown: 150}); closeSheet(); render();
    });
}
function skippedSheet() {
  const list = Object.values(S.ex.skipped).sort((a, b) => (a.date < b.date ? 1 : -1));
  openSheet(`<h2>Bank emails not counted</h2><p class="hint">These mention an amount but aren't a finished payment (OTP, statement, offer, failed or reversed payment). If one IS a payment, tell me the format so the app can learn it.</p>
    ${list.map(s => `<div class="hist-e"><b>${d8(s.date)}</b> · ${esc(s.subject)}<div class="ch">${esc(s.snippet)}</div></div>`).join("")}
    <div class="acts"><button value="cancel" class="btn primary grow">Close</button></div>`, null);
}
function renderExpenseSetup() {
  $("view").innerHTML = `<div class="card"><h3 style="margin:0 0 6px">Your expenses: private to you</h3>
    <p class="hint">The app reads your bank alert emails through a small script in <b>your own</b> Google account, keeps them in a sheet only you can open,
      and shows them here. Family members never see them. Gmail access is read-only.</p>
    <ol class="steps"><li>On a laptop, follow <b>PHONE_SETUP.md → Expenses</b> (about 10 minutes, once).</li>
      <li>In your "My expenses" sheet: <b>Money Manager → Create a device code…</b> (name it "My phone").</li>
      <li>Send yourself the Web app URL and the code privately, paste both below, tap <b>Link</b>.</li></ol>
    <form id="xf"><div class="fields">${field("Web app URL (from your My expenses sheet)", inp("url", "", 'required placeholder="https://script.google.com/…" autocomplete="off"'), "full")}
      ${field("Device code", inp("token", "", 'required type="password" autocomplete="off" placeholder="64 letters and numbers"'), "full")}</div>
      <div class="err" id="xErr"></div><button class="btn primary" style="width:100%;margin-top:8px">Link</button></form></div>
    <p class="sub" style="margin:0 6px">Expenses are separate from family sharing: the family sheet never receives them.</p>`;
  $("xf").onsubmit = async e => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), btn = e.target.querySelector("button");
    btn.disabled = true; $("xErr").textContent = "Checking…";
    try {
      const url = fd.url.trim(), token = fd.token.trim();
      if (familyOn() && url === S.store.cfg.family_url) throw new Error("That's the FAMILY sheet's address. Use the address of your own private \"My expenses\" sheet.");
      const who = await MM.makeClient(url, token, undefined, "expenses sheet")("whoami");
      if (who.kind !== "expenses") throw new Error("That address is not a My expenses script. Use the Web app URL of your private \"My expenses\" sheet.");
      Object.assign(S.ex.cfg, {exp_url: url, exp_token: token, exp_cursor: 0, settings: who.settings});
      await S.ex.save(); $("xErr").textContent = ""; toast(`Linked as ${who.device.name}. Reading your bank emails…`, 4000);
      render(); exSyncNow();
    } catch (ex2) { $("xErr").textContent = ex2.message; }
    finally { btn.disabled = false; }
  };
}
let exTimer = null;
const SCAN_EVERY = 600000;  // new bank emails: every 10 minutes while open; my own changes travel every 30 seconds
const scanDue = () => Date.now() - (Date.parse(S.ex.cfg.exp_last_scan || "") || 0) > SCAN_EVERY;
/** A few seconds after a change made here (or at once when back in the app): upload it and fetch the other device's. */
function scheduleExSync(ms = 1500) { if (!S.ex?.linked()) return; clearTimeout(exTimer); exTimer = setTimeout(() => exSyncNow(scanDue()), ms); }
/** scan true: also read new bank emails. false: only exchange changes, quietly (the screen is redrawn only if something changed). */
async function exSyncNow(scan = true) {
  if (!S.ex?.linked()) return;
  if (S.exSyncing) { S.exAgain = true; return; }  // asked during a running sync: run again right after it
  const store = S.ex, hadError = S.exError; let changed = scan;
  S.exSyncing = true; S.exLeft = 0; if (scan && S.view === "expenses") render();
  try {
    const call = MM.makeClient(S.ex.cfg.exp_url, S.ex.cfg.exp_token, undefined, "expenses sheet");
    const rep = await MM.expSync(store, call, r => { S.exLeft = r.remaining || 0; const st = $("exStatus"); if (st) st.firstChild.textContent = `Reading bank emails… ${S.exLeft ? S.exLeft + " left" : ""}`; }, scan ? 40 : 0);
    S.exError = ""; S.exErrorCode = ""; changed = changed || rep.changes > 0;
    if (rep.refused.length) toast("A change could not be saved in your sheet, so it was undone. Please check the value and try again.", 7000);
    if (rep.added || rep.busy) toast(`${rep.added ? rep.added + " new transaction(s). " : ""}${rep.busy ? "Gmail asked to slow down; the rest is read in a few minutes." : ""}`, rep.busy ? 4000 : 2000);
  } catch (e) { S.exError = e.code === "offline" ? "Offline: showing what's saved on this phone" : e.message; S.exErrorCode = e.code || "error"; }
  finally {
    S.exSyncing = false; S.exLeft = 0;
    if (S.view === "expenses") {
      if (changed || S.exError !== hadError) redrawExpenses();
      else if ($("exStatus")) { $("exStatus").outerHTML = exStatusLine(); $("exStatus").onclick = () => exSyncNow(); }
    }
    if (S.exAgain) { S.exAgain = false; scheduleExSync(300); }
  }
}
/** Redraw without disturbing someone typing in the search box. */
function redrawExpenses() {
  const q = $("eq"), typing = q && document.activeElement === q, pos = typing ? q.selectionStart : 0;
  render();
  if (typing && $("eq")) { $("eq").focus({preventScroll: true}); $("eq").setSelectionRange(pos, pos); }
}

// ================================================================== LENDING
const isOverdue = l => l.status === "open" && l.days_unpaid >= S.fl.overdueDays;
const daysText = n => n === 365 ? "1 year" : `${n} days`;
function filteredLoans(all) {
  const f = S.fl, q = f.q.trim().toLowerCase();
  return all.filter(l => (f.status === "all" || l.status === f.status) && MC.isWho(l, f.who) && (!f.owner || ownerOf(l) === f.owner) &&
    (!f.middleman || (l.middleman || "(direct)") === f.middleman) && [...f.tags].every(t => tagsOf(l.tags).includes(t)) &&
    (!f.from || l.start_date >= f.from) && (!f.to || l.start_date <= f.to) && (!f.overdue || isOverdue(l)) &&
    (!q || `${l.borrower} ${l.middleman} ${l.tags} ${l.notes} ${ownerOf(l)}`.toLowerCase().includes(q)));
}
const LOAN_SORTS = {total_due: ["Biggest balance", (a, b) => b.total_due - a.total_due], interest_due: ["Most interest due", (a, b) => b.interest_due - a.interest_due],
  start_date: ["Recently lent", (a, b) => (a.start_date < b.start_date ? 1 : -1)], borrower: ["Name A–Z", (a, b) => a.borrower.localeCompare(b.borrower)],
  days_unpaid: ["Longest without payment", (a, b) => b.days_unpaid - a.days_unpaid]};
function renderLending() {
  const all = S.store.listLoans(asof()); MC.pruneWho(all, S.fl.who);
  const rows = filteredLoans(all).sort(LOAN_SORTS[S.fl.sort][1]), open = rows.filter(l => l.status === "open");
  const sum = (k, a = rows) => a.reduce((t, l) => t + (+l[k] || 0), 0), dueNow = open.reduce((t, l) => t + Math.max(0, l.interest_due), 0), od = open.filter(isOverdue);
  const nf = activeLoanFilters();
  const base = new Date(asof().slice(0, 7) + "-01T00:00:00"), months = [];
  for (let m = 11; m >= 0; m--) { const d = new Date(base); d.setMonth(d.getMonth() - m); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  $("view").innerHTML = (all.length ? kpis([
    ["Total to collect", inr(sum("outstanding", open) + dueNow), "principal + interest due", "--c7"],
    ["Interest due now", inr(dueNow), `as of ${d8(asof())}`, "--c5"],
    ["Principal outstanding", inr(sum("outstanding", open)), `${open.length} open loan(s)`, "--c2"],
    ["Interest received", inr(sum("interest_paid")), "for the loans shown", "--c6"],
    ["Expected / month", inr(sum("monthly_interest", open)), "on current balances", "--c3"],
    ["Overdue", String(od.length), `no payment for ${daysText(S.fl.overdueDays)} or more`, "--c8"],
  ]) : "") + `
    <div class="seg" id="lStatus">${[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<button data-v="${v}" class="${S.fl.status === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="bar"><input type="search" id="lq" placeholder="Search loans" aria-label="Search borrower, middleman or tag" title="Search borrower, middleman or tag" value="${esc(S.fl.q)}">
      <button class="btn" id="lFilt">Filters${nf ? `<span class="badge-n">${nf}</span>` : ""}</button></div>
    ${MC.borrowers(all).length > 1 ? `<div class="bar whobar"><button class="pickbtn${S.fl.who.size ? " on" : ""}" id="lWho" aria-haspopup="dialog"><span>${esc(MC.whoText(all, S.fl.who))}</span></button>${S.fl.who.size ? `<button class="btn" id="lWhoX" aria-label="Show all borrowers">✕</button>` : ""}</div>` : ""}
    <div class="totals"><span>${rows.length} loan(s) · sorted by ${LOAN_SORTS[S.fl.sort][0].toLowerCase()}</span><span>to collect <b>${inr(sum("outstanding", open) + dueNow)}</b></span></div>
    ${all.length ? `<details class="card charts" ${chartsOpen("L") ? "open" : ""} id="lCharts"><summary>Charts <span class="chev">▾</span></summary><div class="cbody cgrid">
      <div><div class="ctitle">Interest received per month</div><div id="lCol"></div></div>
      ${new Set(open.map(l => l.middleman || "(direct)")).size > 1 ? `<div><div class="ctitle">To collect, by middleman</div><div id="lDonut"></div></div>` : ""}</div></details>` : ""}
    <div id="lList">${rows.map(loanCard).join("") || (all.length ? `<div class="empty"><b>No loans match</b>Change the filters or Open/Closed.</div>`
      : `<div class="empty"><b>No loans yet</b>Tap <b>+</b> to record money you have given on interest.${familyOn() ? "" : "<br><br>To share with family, open More → Family."}</div>`)}</div>`;
  if (all.length) {
    columns($("lCol"), months.map(k => { const d = new Date(k + "-01T00:00:00");
      return {label: d.toLocaleDateString("en-IN", {month: "narrow"}), title: d.toLocaleDateString("en-IN", {month: "long", year: "numeric"}),
        value: rows.reduce((t, l) => t + ((l.interest_by_month || {})[k] || 0), 0)}; }), "var(--c6)", "Interest received");
    const mids = {}; open.forEach(l => { const k = l.middleman || "(direct)"; mids[k] = (mids[k] || 0) + l.total_due; });
    const cm = colorMap(all.map(l => l.middleman || "(direct)"));
    if ($("lDonut")) donut($("lDonut"), Object.entries(mids).sort((a, b) => b[1] - a[1]).map(([l, v]) => ({label: l, value: v, color: cm[l]})), "To collect");
    $("lCharts").ontoggle = e => setChartsOpen("L", e.target.open);
  }
  $("lStatus").onclick = e => { const b = e.target.closest("button"); if (b) { S.fl.status = b.dataset.v; render(); } };
  $("lq").oninput = e => { S.fl.q = e.target.value; const pos = e.target.selectionStart; renderLending(); const q = $("lq"); q.focus(); q.setSelectionRange(pos, pos); };
  $("lFilt").onclick = () => loanFilterSheet(all);
  if ($("lWho")) $("lWho").onclick = () => whoSheet(all);
  if ($("lWhoX")) $("lWhoX").onclick = () => { S.fl.who.clear(); render(); };
  document.querySelectorAll("#lList [data-id]").forEach(b => b.onclick = () => loanDetail(b.dataset.id));
}
function activeLoanFilters() { const f = S.fl; return [f.owner, f.middleman, f.from, f.to, f.overdue].filter(Boolean).length + f.tags.size; }  // borrowers show on their own button
function loanCard(l) {
  const od = isOverdue(l);
  const ps = MC.payState(l, S.fl.overdueDays);
  return `<button class="item" data-id="${esc(l.id)}"><i class="av" style="--a:${avColor(l.borrower)}">${esc(initials(l.borrower))}</i><div class="ib">
    <div class="row"><span class="t">${esc(l.borrower)}${lock(l)}</span><span class="big">${inr(l.total_due)}</span></div>
    <div class="row sub"><span>${l.middleman ? `via ${esc(l.middleman)}` : "direct"} · ${esc(moneyOf(l))}${waiting(l)}</span><span>to collect</span></div>
    <div class="mini"><span>Lent <b>${inr(l.lent)}</b></span><span>${pct(l.rate)}/${l.rate_unit === "month" ? "mo" : "yr"}${l.interest_method !== "simple" ? " compound" : ""}</span>
      <span>Interest due <b ${l.interest_due > 0.5 ? `class="due"` : `style="color:var(--good)"`}>${l.interest_due < -0.5 ? "−" + inr(-l.interest_due) + " adv." : inr(l.interest_due)}</b></span>
      ${l.status === "closed" ? `<span class="badge grey">Closed ${d8(l.closed_date)}</span>` : `<span class="badge grey">${ps.paid}</span><span class="badge ${ps.cls}">${ps.clear}</span>`}</div>
    ${tagsOf(l.tags).length ? `<div style="margin-top:6px">${tagsOf(l.tags).map(t => `<span class="tag sm">${esc(t)}</span>`).join("")}</div>` : ""}</div></button>`;
}
/** Tick one or more borrowers; only their loans stay in the list, the totals and the charts. */
function whoSheet(all) {
  const set = new Set(S.fl.who);
  openSheet(`<h2>Borrowers</h2><p class="hint">Tick the names you want to see.</p><div id="whoList"></div>
    <div class="acts"><button value="none" class="btn">All borrowers</button><button value="ok" class="btn primary grow">Show loans</button></div>`,
    async (fd, act) => { if (act === "none") set.clear(); S.fl.who = set; closeSheet(); render(); },
    f => { const go = f.querySelector('[value="ok"]'), say = () => { go.textContent = set.size ? `Show ${MC.whoText(all, set).length < 22 ? MC.whoText(all, set) : `${set.size} borrowers`}` : "Show all"; };
      MC.whoPicker(f.querySelector("#whoList"), all, set, say); say(); });
}
function loanFilterSheet(all) {
  const f = S.fl;
  openSheet(`<h2>Filter &amp; sort loans</h2><div class="fields">
    ${field("Sort by", sel("sort", Object.entries(LOAN_SORTS).map(([k, v]) => [k, v[0]]), f.sort), "full")}
    ${field("Whose money", sel("owner", [["", "Everyone's"], ...uniq(all.map(ownerOf))], f.owner))}
    ${field("Middleman", sel("middleman", [["", "All"], ...uniq(all.map(l => l.middleman || "(direct)"))], f.middleman))}
    ${field("Lent from", inp("from", f.from, 'type="date"'))}${field("Lent to", inp("to", f.to, 'type="date"'))}
    <label class="check full"><input type="checkbox" name="overdue" ${f.overdue ? "checked" : ""}> Only overdue (no payment for <input name="days" value="${f.overdueDays}" inputmode="numeric" style="width:64px;padding:6px;margin:0 4px"> days or more)</label>
    <div class="full"><div class="sub" style="margin-bottom:6px">Tags (all selected must match)</div><div id="ftags">${uniq(all.flatMap(l => tagsOf(l.tags))).map(t => `<span class="tag${f.tags.has(t) ? " on" : ""}" data-t="${esc(t)}">${esc(t)}</span>`).join("") || `<span class="sub">No tags yet</span>`}</div></div>
    </div><div class="acts"><button value="clear" class="btn">Clear</button><button value="ok" class="btn primary grow">Show results</button></div>`,
    async (fd, act) => {
      if (act === "clear") Object.assign(f, {owner: "", middleman: "", from: "", to: "", overdue: false, sort: "days_unpaid"}), f.tags.clear();
      else Object.assign(f, {sort: fd.sort, owner: fd.owner, middleman: fd.middleman, from: fd.from, to: fd.to, overdue: !!fd.overdue, overdueDays: Math.max(1, +fd.days || 365)});
      closeSheet(); render();
    },
    fm => fm.querySelectorAll("#ftags .tag").forEach(t => t.onclick = () => { t.classList.toggle("on"); f.tags.has(t.dataset.t) ? f.tags.delete(t.dataset.t) : f.tags.add(t.dataset.t); }));
}
function ownerFields(v, rows) {
  return field("Whose money", inp("owner", v.owner || myName(), 'list="dlOwners" required') + dl("dlOwners", [...memberNames(), ...rows.map(ownerOf)])) +
    `<label class="check"><input type="checkbox" name="private" ${v.private ? "checked" : ""}> 🔒 Only me</label>`;
}
function metaLine(r) {
  if (!r || !r.created_by) return "";
  const when = r.updated_at ? dayTime(r.updated_at) : "";
  return `<div class="hint">Added by <b>${esc(r.created_by)}</b>${r.updated_by && when ? ` · changed by <b>${esc(r.updated_by)}</b>, ${esc(when)}` : ""}${r.dirty ? ` · <span class="badge amber">not uploaded yet</span>` : ""}</div>`;
}
function loanSheet(l = null, prefill = {}, after = null) {
  const v = Object.assign({rate_unit: "year", start_date: today()}, l || {}, prefill), rows = S.store.listLoans(asof());
  if (l) sheetNext = {table: "loans", id: l.id, label: `Loan to ${l.borrower}`};
  openSheet(`<h2>${l ? "Edit loan" : "Lend money"}</h2><div class="fields">
    ${field("Given to (borrower)", inp("borrower", v.borrower, 'required list="dlB" autocomplete="off"'), "full")}
    ${field("Amount lent (₹)", inp("principal", v.principal, 'required inputmode="decimal"'))}${field("Date lent", inp("start_date", v.start_date, 'type="date" required'))}
    ${field("Interest rate (%)", inp("rate", v.rate, 'required inputmode="decimal" placeholder="e.g. 24"'))}${field("Per (₹ per ₹100)", sel("rate_unit", [["year", "year"], ["month", "month"]], v.rate_unit))}
    ${field("Interest type", sel("interest_type", MC.loanTypes, v.interest_type || "simple"), "full")}
    ${field("Middleman", inp("middleman", v.middleman, 'list="dlM" placeholder="empty if direct"'))}${field("Expected back (optional)", inp("due_date", v.due_date, 'type="date"'))}
    ${ownerFields(v, rows)}
    ${field("Tags (comma separated)", inp("tags", v.tags, 'placeholder="village, business"'), "full")}
    ${field("Notes", `<textarea name="notes" placeholder="Security, cheque no., witness…">${esc(v.notes || "")}</textarea>`, "full")}
    <div class="full hint" id="lp"></div></div>
    ${dl("dlB", rows.map(x => x.borrower))}${dl("dlM", rows.map(x => x.middleman))}
    <div class="err"></div><div class="acts"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="save" class="btn primary grow">${l ? "Save" : "Add loan"}</button></div>`,
    async fd => {
      const id = await commit(() => S.store.saveLoan(Object.assign(fd, {id: l?.id, private: fd.private ? 1 : 0})), l ? "Saved" : "Loan added");
      after ? await after(id) : l ? loanDetail(id) : closeSheet();
    },
    f => { const upd = () => { const p = +String(f.elements.principal.value).replace(/,/g, "") || 0, r = +f.elements.rate.value || 0, m = f.elements.rate_unit.value === "month";
      $("lp").innerHTML = p && r ? `Interest <b>${inr(p * r / 100 * (m ? 1 : 1 / 12), 2)} a month</b> · ${inr(p * r / 100 * (m ? 12 : 1))} a year (${pct((r * (m ? 12 : 1)).toFixed(2))} yearly)` + MC.loanTypeHint(p, r * (m ? 12 : 1), f.elements.interest_type.value, l ? l.interest_type || "simple" : undefined) : ""; };
      f.oninput = upd; upd(); });
}
function loanDetail(id) {
  let det; try { det = S.store.loanDetail(id, asof()); } catch (e) { closeSheet(); return toast(e.message); }
  const l = det.loan, closed = l.status === "closed", KN = {interest: "Interest received", repayment: "Money returned", topup: "Lent more"};
  sheetNext = {table: "loans", id: l.id, label: `Loan to ${l.borrower}`, live: () => loanDetail(id)};
  const ledger = [`<div class="e"><div class="row"><span><span class="badge blue">Lent</span> <span style="white-space:nowrap">${d8(l.start_date)}</span></span><b>${inr(l.principal, 2)}</b></div></div>`]
    .concat(det.payments.map(p => `<div class="e"><div class="row"><span><span class="badge ${p.kind === "interest" ? "green" : p.kind === "repayment" ? "amber" : "blue"}">${KN[p.kind]}</span> <span style="white-space:nowrap">${d8(p.date)}</span></span>
      <span><b>${inr(p.amount, 2)}</b> <button class="btn sm" data-editpay="${esc(p.id)}" type="button" aria-label="Change or delete this entry">Edit</button></span></div>
      <div class="sub">${MC.entryNote(p) ? `${MC.entryNote(p)} · ` : ""}${p.to_interest ? `→ interest ${inr(p.to_interest, 2)} ` : ""}${p.to_principal ? `→ principal ${inr(p.to_principal, 2)} ` : ""}· left: ${inr(p.principal_after)} + interest ${p.interest_due_after < -0.005 ? "−" + inr(-p.interest_due_after, 2) + " adv." : inr(p.interest_due_after, 2)}${p.note ? ` · ${esc(p.note)}` : ""}</div></div>`));
  openSheet(`<h2>${esc(l.borrower)}${lock(l)} ${closed ? `<span class="badge grey">Closed</span>` : `<span class="badge green">Open</span>`}</h2>
    <div class="hint"><b>${esc(moneyOf(l))}</b> · ${l.middleman ? `via <b>${esc(l.middleman)}</b> · ` : ""}${pct(l.rate)} per ${l.rate_unit} (${pct(l.yearly_rate)} a year), ${MC.loanWord(l)} · lent ${d8(l.start_date)}</div>
    ${metaLine(l)}
    <div class="sum2">
      <div><small>Total to collect</small><b>${inr(l.total_due, 2)}</b></div><div><small>Interest due now</small><b class="due">${l.interest_due < 0 ? "−" + inr(-l.interest_due, 2) + " adv." : inr(l.interest_due, 2)}</b></div>
      <div><small>Principal outstanding</small><b>${inr(l.outstanding, 2)}</b></div><div><small>Interest received</small><b style="color:var(--good)">${inr(l.interest_paid, 2)}</b></div>
      <div><small>Total lent</small><b>${inr(l.lent, 2)}</b></div><div><small>Interest / month now</small><b>${inr(l.monthly_interest, 2)}</b></div>
      ${l.carried ? `<div><small>Unpaid interest added</small><b>${inr(l.carried, 2)}</b></div>` : ""}
      ${l.interest_discount ? `<div><small>Discount given so far</small><b>${inr(l.interest_discount, 2)}</b></div>` : ""}${l.interest_clear_to && !closed ? `<div><small>Interest clear up to</small><b>${d8(l.interest_clear_to)}</b>${l.days_unpaid ? `<span class="hint">unpaid ${l.days_unpaid} day${l.days_unpaid === 1 ? "" : "s"}</span>` : ""}</div>` : ""}
      <div><small>Last payment</small><b>${l.last_payment ? d8(l.last_payment) : "None yet"}</b></div></div>
    ${closed ? "" : `<div class="acts" style="margin-top:0"><button value="repayment" class="btn alt grow" formnovalidate>Money returned</button><button value="interest" class="btn primary grow" formnovalidate>+ Interest received</button></div>`}
    <h3 style="font-size:15px;margin:16px 0 4px">Entries</h3><div class="ledger">${ledger.join("")}</div>
    <p class="hint">Money returned pays interest due first; anything more reduces the principal.${MC.loanTypeNote(l)}</p>
    ${MC.loanPart(det)}
    <div class="err"></div>
    <div class="acts">${closed ? `<button value="reopen" class="btn alt" formnovalidate>Reopen</button><button value="editclose" class="btn" formnovalidate>Edit closing</button>` : `<button value="topup" class="btn alt" formnovalidate>Lend more</button>`}
      <button value="edit" class="btn" formnovalidate>Edit</button>${familyOn() ? `<button value="history" class="btn" formnovalidate>History</button>` : ""}
      <button value="statement" class="btn" formnovalidate>Statement</button><button value="cancel" class="btn grow" formnovalidate>Done</button></div>
    <div class="acts acts-end"><button value="delete" class="btn danger" formnovalidate>Delete loan</button>${closed ? "" : `<button value="close" class="btn end" formnovalidate>Close loan</button>`}</div>`,
    async (fd, act) => {
      if (["interest", "repayment", "topup"].includes(act)) return paySheet(l, act);
      if (act === "edit") return loanSheet(l);
      if (act === "history") return historySheet(l.id, `History: ${l.borrower}`, () => loanDetail(l.id));
      if (act === "close") return closeLoanSheet(l);
      if (act === "editclose") return closeLoanSheet(l, true);
      if (act === "reopen") { await commit(() => S.store.reopenLoan(l.id), "Reopened"); return loanDetail(l.id); }
      if (act === "statement") return shareCsv(`loan_${l.borrower.replace(/\W+/g, "_")}_${today()}.csv`,
        ["Date", "Entry", "Amount", "To interest", "To principal", "Discount", "Interest clear up to", "Principal after", "Interest due after", "Note"],
        [[l.start_date, "Lent", l.principal, "", "", "", "", l.principal, 0, l.notes]].concat(det.payments.map(p => [p.date, KN[p.kind], p.amount, p.to_interest, p.to_principal, p.discount, p.kind === "interest" ? p.clear_to || "" : "", p.principal_after, p.interest_due_after, p.note])));
      if (act === "delete") { if (!confirm(`Delete the loan to ${l.borrower} and its ${det.payments.length} entries?${familyOn() ? " They are archived in the family history." : ""}`)) return;
        await commit(() => S.store.deleteRow("loans", l.id), "Loan deleted"); return closeSheet(); }
    },
    f => { MC.wireLoanPart(f, det, () => loanDetail(l.id)); f.querySelectorAll("[data-editpay]").forEach(b => b.onclick = () => paySheet(l, null, det.payments.find(p => p.id === b.dataset.editpay))); });
}
function paySheet(l, kind, p = null) {
  kind = p ? p.kind : kind;
  const title = p ? "Edit entry" : {interest: "Interest received", repayment: "Money returned", topup: "Lend more money"}[kind];
  const help = {interest: `Interest due now: <b>${inr(Math.max(0, l.interest_due), 2)}</b>. More than that is kept as advance.`,
    repayment: `Pays interest due (${inr(Math.max(0, l.interest_due), 2)}) first, then principal (${inr(l.outstanding, 2)}). Full settlement today: <b>${inr(l.total_due, 2)}</b>.`,
    topup: `Adds to the principal from this date at ${pct(l.rate)} per ${l.rate_unit}.`}[kind];
  const v = p ? {date: p.date, amount: p.amount, note: p.note || "", clear_to: p.kind === "interest" ? p.clear_to || "" : ""}
    : {date: today(), amount: kind === "interest" ? Math.max(0, l.interest_due).toFixed(2) : "", note: "", clear_to: ""};
  sheetNext = {table: "loans", id: l.id, label: `Loan to ${l.borrower}`};
  openSheet(`<h2>${title}</h2><div class="hint">${esc(l.borrower)} · ${p ? "Saving works the loan out again from this entry on." : help}</div><div class="fields">
    ${field("Type", sel("kind", [["interest", "Interest received"], ["repayment", "Money returned"], ["topup", "Lend more"]], kind), "full")}
    ${field("Amount (₹)", inp("amount", v.amount, 'required inputmode="decimal"'))}
    ${field("Date paid", inp("date", v.date, `type="date" required min="${l.start_date}"`))}
    ${field("Note", inp("note", v.note, 'placeholder="cash / UPI / via middleman"'), "full")}
    <div class="full" data-disc><label class="check"><input type="checkbox" name="disc" ${v.clear_to ? "checked" : ""}> Give a discount: interest is clear up to a date</label>
      <div class="fields" data-discbox style="margin-top:10px">${field("Interest clear up to", inp("clear_to", v.clear_to, `type="date" min="${l.start_date}"`), "full")}<div class="full hint" data-discout aria-live="polite"></div></div></div>
    ${kind === "repayment" && !p ? `<div class="full"><button value="full" class="btn sm" formnovalidate>Fill full settlement</button></div>` : ""}
    </div><div class="err"></div><div class="acts">${p ? `<button value="delete" class="btn danger" formnovalidate>Delete</button>` : ""}<button value="back" class="btn" formnovalidate>Back</button><button value="save" class="btn primary grow">Save</button></div>`,
    async (fd, act) => {
      if (act === "back") return loanDetail(l.id);
      if (act === "full") { $("sheetForm").elements.amount.value = l.total_due.toFixed(2); return; }
      if (act === "delete") { if (!confirm("Delete this entry? The loan is worked out again without it.")) return;
        await commit(() => S.store.deletePayment(p.id), "Entry deleted"); return loanDetail(l.id); }
      const disc = fd.kind === "interest" && fd.disc;
      if (disc && !fd.clear_to) throw new Error("Choose the date interest is clear up to");
      await commit(() => S.store.addPayment({id: p?.id, loan_id: l.id, kind: fd.kind, date: fd.date, amount: fd.amount, note: fd.note, clear_to: disc ? fd.clear_to : ""}), p ? "Saved" : `${title} saved`);
      const fresh = S.store.loanDetail(l.id, asof()).loan;
      if (!p && fresh.status === "open" && fresh.settled && confirm(`${l.borrower} has paid everything back. Close this loan?`))
        await commit(() => S.store.closeLoan(l.id, fd.date, "Fully repaid"), "Loan closed");
      loanDetail(l.id);
    },
    f => {
      const el = f.elements, wrap = f.querySelector("[data-disc]"), box = f.querySelector("[data-discbox]"), out = f.querySelector("[data-discout]");
      const upd = () => {
        const on = el.kind.value === "interest"; wrap.style.display = on ? "" : "none"; box.style.display = on && el.disc.checked ? "grid" : "none";
        if (!on || !el.disc.checked) return;
        if (!el.clear_to.value) el.clear_to.value = el.date.value;
        const q = {id: p?.id, loan_id: l.id, kind: "interest", date: el.date.value, amount: String(el.amount.value).replace(/,/g, "") || 0, clear_to: el.clear_to.value};
        try { out.innerHTML = MC.discountText(S.store.previewPayment(q), q.date, q.clear_to, +q.amount); } catch (e) { out.textContent = e.message; }
      };
      f.addEventListener("change", upd); el.amount.addEventListener("input", upd); upd();
    });
}
/** Close a loan, or (edit) change the day and note of a loan already closed. */
function closeLoanSheet(l, edit = false) {
  sheetNext = {table: "loans", id: l.id, label: `Loan to ${l.borrower}`};
  openSheet(`<h2>${edit ? "Edit closing" : "Close loan"}: ${esc(l.borrower)}</h2>
    <p class="hint">${edit ? "Interest stops on the close date. Changing it works the loan out again." : l.settled ? "Everything has been paid back." : `Still to collect: <b>${inr(l.total_due, 2)}</b>. Record the final repayment first, or tick “close anyway” if the rest was settled or waived.`}</p>
    <div class="fields">${field("Close date", inp("date", edit ? l.closed_date : today(), `type="date" required min="${l.start_date}"`))}${field("Note", inp("note", edit ? l.close_note || "" : "", 'placeholder="fully repaid / waived"'))}
    ${l.settled || edit ? "" : `<label class="check full"><input type="checkbox" name="force"> Close anyway (settled outside / waived)</label>`}</div>
    <div class="err"></div><div class="acts"><button value="back" class="btn" formnovalidate>Back</button><button value="save" class="btn ${edit ? "primary" : "danger"} grow">${edit ? "Save" : "Close loan"}</button></div>`,
    async (fd, act) => { if (act === "back") return loanDetail(l.id);
      await commit(() => S.store.closeLoan(l.id, fd.date, fd.note, edit || !!fd.force), edit ? "Saved" : "Loan closed"); loanDetail(l.id); });
}

// ================================================================== INVESTMENTS
const invState = i => i.status === "closed" ? "closed" : i.matured ? "matured" : "active";
function filteredInv(all) {
  const f = S.fi, q = f.q.trim().toLowerCase();
  return all.filter(i => (f.status === "all" || invState(i) === f.status) && (!f.owner || ownerOf(i) === f.owner) && (!f.kind || i.kind === f.kind) &&
    (!f.inst || i.institution === f.inst) && (!f.holder || i.holder === f.holder) && [...f.tags].every(t => tagsOf(i.tags).includes(t)) &&
    (!f.within || (i.days_left != null && i.days_left >= 0 && i.days_left <= +f.within)) &&
    (!q || `${i.name} ${i.institution} ${i.holder} ${i.notes} ${i.tags} ${i.kind} ${ownerOf(i)} ${i.fd_number || ""} ${i.fd_number_now}`.toLowerCase().includes(q)));
}
const INV_SORTS = {maturity_date: ["Matures soonest", (a, b) => (a.matures_on || "9999") < (b.matures_on || "9999") ? -1 : 1],
  value_today: ["Biggest value", (a, b) => b.value_today - a.value_today], rate: ["Highest rate", (a, b) => b.rate_now - a.rate_now],
  start_date: ["Newest", (a, b) => (a.start_date < b.start_date ? 1 : -1)], name: ["Name A–Z", (a, b) => a.name.localeCompare(b.name)]};
function renderInvestments() {
  const all = S.store.listInvestments(asof()), rows = filteredInv(all).sort(INV_SORTS[S.fi.sort][1]), live = rows.filter(i => i.status !== "closed");
  const inv = live.reduce((a, i) => a + i.put_in, 0), now = live.reduce((a, i) => a + i.amount_now, 0), owed = rows.reduce((a, i) => a + i.owed, 0), val = live.reduce((a, i) => a + i.value_today, 0), earned = live.reduce((a, i) => a + i.interest_earned, 0);
  const atMat = live.reduce((a, i) => a + (i.maturity_value ?? i.value_today), 0), wRate = now ? live.reduce((a, i) => a + i.rate_now * i.amount_now, 0) / now : 0;
  const soon = live.filter(i => i.days_left != null && i.days_left >= 0 && i.days_left <= 30);
  const nf = [S.fi.owner, S.fi.kind, S.fi.inst, S.fi.holder, S.fi.within].filter(Boolean).length + S.fi.tags.size;
  $("view").innerHTML = (all.length ? kpis([
    ["Value today", inr(val), `${live.length} active · invested ${inr(inv)}`, "--c3"], ...(owed ? [["Owed to the bank", inr(owed), `${inr(val - owed)} left for you`, "--c2"]] : []), ["Interest so far", inr(earned), "incl. interest paid out", "--c6"],
    ["Value at maturity", inr(atMat), `+${inr(atMat - val)} still to come`, "--c7"], ["Average rate", pct(wRate.toFixed(2)), "weighted by amount", "--c4"],
    ["Maturing in 30 days", inr(soon.reduce((a, i) => a + (i.maturity_value || 0), 0)), `${soon.length} investment(s)`, "--c2"],
  ]) : "") + `
    <div class="seg" id="iStatus">${[["active", "Active"], ["matured", "Matured"], ["closed", "Closed"], ["all", "All"]].map(([v, l]) => `<button data-v="${v}" class="${S.fi.status === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="bar"><input type="search" id="iq" placeholder="Search investments" aria-label="Search name, bank, FD number or holder" title="Search name, bank, FD number or holder" value="${esc(S.fi.q)}">
      <button class="btn" id="iFilt">Filters${nf ? `<span class="badge-n">${nf}</span>` : ""}</button></div>
    <div class="totals"><span>${rows.length} shown · ${INV_SORTS[S.fi.sort][0].toLowerCase()}</span><span>value <b>${inr(rows.reduce((a, i) => a + i.value_today, 0))}</b></span></div>
    ${all.length ? `<details class="card charts" ${chartsOpen("I") ? "open" : ""} id="iCharts"><summary>Charts <span class="chev">▾</span></summary><div class="cbody cgrid">
      <div><div class="row" style="align-items:center"><span class="ctitle">Where it is</span>${sel("by", [["institution", "By bank"], ["kind", "By type"], ["holder", "By holder"], ["owner", "By whose money"]], S.fi.by).replace("<select", '<select id="iBy" class="minisel"')}</div>
      <div id="iDonut"></div></div><div><div class="ctitle">Maturing in the next 12 months</div><div id="iCol"></div></div></div></details>` : ""}
    <div id="iList">${rows.map(invCard).join("") || (all.length ? `<div class="empty"><b>No investments match</b>Change the filters.</div>`
      : `<div class="empty"><b>No investments yet</b>Tap <b>+</b> to add an FD; value today is worked out automatically.</div>`)}</div>`;
  if (all.length) {
    const g = {}; live.forEach(i => { const k = (S.fi.by === "owner" ? ownerOf(i) : i[S.fi.by]) || "(not set)"; g[k] = (g[k] || 0) + i.value_today; });
    const cm = colorMap(Object.keys(g));
    donut($("iDonut"), Object.entries(g).sort((a, b) => b[1] - a[1]).map(([l, v]) => ({label: l, value: v, color: cm[l]})), "Value today");
    const base = new Date(asof().slice(0, 7) + "-01T00:00:00"), months = [];
    for (let m = 0; m < 12; m++) { const d = new Date(base); d.setMonth(d.getMonth() + m); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
    columns($("iCol"), months.map(k => { const d = new Date(k + "-01T00:00:00"); return {label: d.toLocaleDateString("en-IN", {month: "narrow"}),
      title: d.toLocaleDateString("en-IN", {month: "long", year: "numeric"}), value: live.filter(i => (i.matures_on || "").slice(0, 7) === k).reduce((a, i) => a + i.maturity_value, 0)}; }), "var(--c7)", "Maturity value");
    $("iBy").onchange = e => { S.fi.by = e.target.value; render(); };
    $("iCharts").ontoggle = e => setChartsOpen("I", e.target.open);
  }
  $("iStatus").onclick = e => { const b = e.target.closest("button"); if (b) { S.fi.status = b.dataset.v; render(); } };
  $("iq").oninput = e => { S.fi.q = e.target.value; const pos = e.target.selectionStart; renderInvestments(); const q = $("iq"); q.focus(); q.setSelectionRange(pos, pos); };
  $("iFilt").onclick = () => invFilterSheet(all);
  document.querySelectorAll("#iList [data-id]").forEach(b => b.onclick = () => MC.invDetail(b.dataset.id));
}
function invCard(i) {
  const st = invState(i);
  const badge = st === "closed" ? `<span class="badge grey">Closed</span>` : st === "matured" ? `<span class="badge amber">${i.ask_renewed ? "Matured: renewed?" : "Matured"}</span>`
    : i.days_left != null ? `<span class="badge ${i.days_left <= 30 ? "red" : i.days_left <= 90 ? "amber" : "green"}">${i.days_left} days left</span>` : `<span class="badge blue">Open-ended</span>`;
  return `<button class="item" data-id="${esc(i.id)}"><i class="av" style="--a:${avColor(i.institution || i.name)}">${esc(initials(i.institution || i.name))}</i><div class="ib">
    <div class="row"><span class="t">${esc(i.name)}${lock(i)}</span><span class="big">${inr(i.value_today)}</span></div>
    <div class="row sub"><span>${esc([i.institution, i.holder, i.fd_number_now && `no. ${i.fd_number_now}`].filter(Boolean).join(" · ") || i.kind)} · ${esc(ownerOf(i) === "Me" ? "mine" : ownerOf(i) + "'s")}${waiting(i)}</span><span>value today</span></div>
    <div class="mini"><span>Invested <b>${inr(i.principal)}</b></span><span>${pct(i.rate_now)} ${i.payout === "payout" ? "paid out" : i.compounding}</span>
      <span style="color:var(--good)">+${inr(i.interest_earned)}</span>${i.maturity_value != null ? `<span>At maturity <b>${inr(i.maturity_value)}</b></span>` : ""}${i.owed ? `<span>Owes bank <b class="due">${inr(i.owed)}</b></span>` : ""}${badge}</div></div></button>`;
}
function invFilterSheet(all) {
  const f = S.fi;
  openSheet(`<h2>Filter &amp; sort investments</h2><div class="fields">
    ${field("Sort by", sel("sort", Object.entries(INV_SORTS).map(([k, v]) => [k, v[0]]), f.sort), "full")}
    ${field("Whose money", sel("owner", [["", "Everyone's"], ...uniq(all.map(ownerOf))], f.owner))}${field("Type", sel("kind", [["", "All"], ...uniq(all.map(i => i.kind))], f.kind))}
    ${field("Bank", sel("inst", [["", "All"], ...uniq(all.map(i => i.institution))], f.inst))}${field("Holder", sel("holder", [["", "All"], ...uniq(all.map(i => i.holder))], f.holder))}
    ${field("Maturing within", sel("within", [["", "Any time"], ["30", "30 days"], ["90", "90 days"], ["365", "1 year"]], f.within), "full")}
    <div class="full"><div class="sub" style="margin-bottom:6px">Tags</div><div id="ftags">${uniq(all.flatMap(i => tagsOf(i.tags))).map(t => `<span class="tag${f.tags.has(t) ? " on" : ""}" data-t="${esc(t)}">${esc(t)}</span>`).join("") || `<span class="sub">No tags yet</span>`}</div></div>
    </div><div class="acts"><button value="clear" class="btn">Clear</button><button value="ok" class="btn primary grow">Show results</button></div>`,
    async (fd, act) => {
      if (act === "clear") Object.assign(f, {owner: "", kind: "", inst: "", holder: "", within: "", sort: "maturity_date"}), f.tags.clear();
      else Object.assign(f, {sort: fd.sort, owner: fd.owner, kind: fd.kind, inst: fd.inst, holder: fd.holder, within: fd.within});
      closeSheet(); render();
    },
    fm => fm.querySelectorAll("#ftags .tag").forEach(t => t.onclick = () => { t.classList.toggle("on"); f.tags.has(t.dataset.t) ? f.tags.delete(t.dataset.t) : f.tags.add(t.dataset.t); }));
}
function invSheet(i = null, prefill = {}) {
  const v = Object.assign({kind: "FD", compounding: "yearly", payout: "cumulative", start_date: today(), status: "active", auto_renew: i ? "ask" : "yes"}, i || {}, prefill);
  const all = S.store.listInvestments(asof()), renew = ["yes", "no"].includes(v.auto_renew) ? v.auto_renew : "ask", back = i ? () => MC.invDetail(i.id) : null;
  if (i) sheetNext = {table: "investments", id: i.id, label: i.name || i.kind};
  openSheet(`<h2>${i ? "Edit investment" : "Add investment"}</h2><div class="fields">
    ${field("Type", sel("kind", MM.INV_KINDS, v.kind))}${field("Name", inp("name", v.name, 'placeholder="SBI 1-year FD"'))}
    ${field("Bank", inp("institution", v.institution, 'list="dlI"'))}${field("FD number (optional)", inp("fd_number", v.fd_number, 'maxlength="60" autocomplete="off"'))}
    ${field("Holder", inp("holder", v.holder, 'list="dlH" placeholder="Self, spouse…"'), "full")}
    ${field("Amount (₹)", inp("principal", v.principal, 'required inputmode="decimal"'))}${field("Rate (% a year)", inp("rate", v.rate, 'required inputmode="decimal"'))}
    ${field("Compounding", sel("compounding", [["yearly", "Yearly"], ["half-yearly", "Half-yearly"], ["quarterly", "Quarterly"], ["monthly", "Monthly"], ["simple", "Simple"]], v.compounding))}
    ${field("Interest", sel("payout", [["cumulative", "Reinvested"], ["payout", "Paid out to me"]], v.payout))}
    ${field("Start date", inp("start_date", v.start_date, 'type="date" required'))}${field("Maturity date", inp("maturity_date", v.maturity_date, 'type="date"'))}
    ${field("When it matures", sel("auto_renew", [["yes", "Renews with the interest added"], ["no", "Stops"], ...(renew === "ask" ? [["ask", "Ask me then"]] : [])], renew), "full")}
    ${MC.takeFields(i)}
    ${ownerFields(v, all)}
    ${field("Tags", inp("tags", v.tags, 'placeholder="tax saver, emergency"'), "full")}
    ${field("Notes", `<textarea name="notes">${esc(v.notes || "")}</textarea>`, "full")}
    <label class="check full"><input type="checkbox" name="closed" ${v.status === "closed" ? "checked" : ""}> Closed / withdrawn</label>
    <div class="full fields" id="cbox" style="display:${v.status === "closed" ? "grid" : "none"}">${field("Closed on", inp("closed_date", v.closed_date || (v.matures_on && v.matures_on < today() ? v.matures_on : today()), 'type="date"'))}
      ${field("Amount received", inp("closed_amount", v.closed_amount ?? "", 'inputmode="decimal" placeholder="optional"'))}${i && i.owed && i.status !== "closed" ? `<p class="full hint">${inr(i.owed, 2)} is owed to the bank on this one. If the bank kept it from the money it gave you, type the full value here and also record “Pay back”.</p>` : ""}</div>
    <div class="full hint" id="ip"></div></div>
    ${dl("dlI", all.map(x => x.institution))}${dl("dlH", all.map(x => x.holder))}${metaLine(i)}
    <div class="err"></div><div class="acts">${i ? `<button value="delete" class="btn danger" formnovalidate>Delete</button>` : ""}
      ${i && familyOn() ? `<button value="history" class="btn" formnovalidate>History</button>` : ""}
      <button value="${i ? "back" : "cancel"}" class="btn" formnovalidate>${i ? "Back" : "Cancel"}</button><button value="save" class="btn primary grow">Save</button></div>`,
    async (fd, act) => {
      if (act === "back") return back();
      if (act === "history") return historySheet(i.id, `History: ${i.name}`, back);
      if (act === "delete") { if (!confirm(`Delete "${i.name}"${i.taken_count ? ", its LD/AD loans and their links" : ""}?${familyOn() ? " It is archived in the family history." : ""}`)) return; await commit(() => S.store.deleteRow("investments", i.id), "Deleted"); return closeSheet(); }
      const data = Object.assign({}, fd, {id: i?.id, status: fd.closed ? "closed" : "active", private: fd.private ? 1 : 0});
      delete data.take_rate; delete data.take_compounding; Object.assign(data, MC.takeData(i, fd));
      await commit(() => S.store.saveInvestment(data), data.take_apply.length ? "Saved. LD/AD loans were recalculated" : i ? "Saved" : "Investment added");
      i ? back() : closeSheet();
    },
    f => { const upd = () => {
      const g = n => f.elements[n].value, p = +String(g("principal")).replace(/,/g, "") || 0, r = +g("rate") || 0, st = g("start_date"), mt = g("maturity_date"), po = g("payout") === "payout";
      MC.takeNote(i, f);
      $("cbox").style.display = f.elements.closed.checked ? "grid" : "none";
      if (!p || !st) return $("ip").textContent = "";
      const on = mt && mt < today() ? mt : today();
      const vt = po ? p : MM.fdValue(p, r, st, on, g("compounding")), vm = mt ? (po ? p : MM.fdValue(p, r, st, mt, g("compounding"))) : null;
      $("ip").innerHTML = `Value today <b>${inr(vt, 2)}</b>${vm ? ` · at maturity <b>${inr(vm, 2)}</b>` : ""}${vm && mt < today() && f.elements.auto_renew.value === "yes" ? " · renewed since then" : ""}${po ? " · interest is paid out" : ""}`; };
      f.oninput = upd; upd(); });
}

// ================================================================== HISTORY
const FIELD_NAME = {fd_number: "FD number", auto_renew: "at maturity", renewals: "renewal corrections", take_rate: "rate for LD/AD loans", take_compounding: "interest on LD/AD loans", mode: "paid back", principal: "amount", rate_unit: "rate per", interest_type: "interest type", start_date: "start", maturity_date: "maturity", due_date: "due date", closed_date: "closed on",
  closed_amount: "amount received", close_note: "closing note", only_me: "only me"};
function fmtChanges(ch) {
  const empty = x => x === null || x === undefined || x === "" || x === 0 || x === "0" || x === false;
  const keys = Object.keys(ch || {}).filter(k => !["loan_id", "inv_id", "taking_id", "entered_at", "renew_count"].includes(k) && !(ch[k][0] === null && empty(ch[k][1])));
  const WORDS = {auto_renew: {yes: "renews", no: "stops", ask: "ask me"}, mode: {all: "everything", part: "a part"}};
  const fixes = x => { try { return Object.entries(JSON.parse(x)).map(([n, f]) => `renewal ${n}: ${[f.amount != null && inr(f.amount, 2), f.rate != null && pct(f.rate), f.fd_number].filter(Boolean).join(", ")}`).join("; "); } catch (e) { return String(x); } };
  const v = (x, k) => x && k === "renewals" ? fixes(x) : WORDS[k] && WORDS[k][x] ? WORDS[k][x] : x === null || x === undefined || x === "" ? "—" : x === true ? "yes" : x === false ? "no" : ["principal", "amount", "closed_amount"].includes(k) && !isNaN(+x) ? inr(+x, 2) : /^\d{4}-\d\d-\d\d$/.test(x) ? dmy(x) : String(x);
  return keys.map(k => `${esc(FIELD_NAME[k] || k.replace(/_/g, " "))}: ${ch[k][0] === null ? "" : esc(v(ch[k][0], k)) + " → "}<b>${esc(v(ch[k][1], k))}</b>`).join(" · ");
}
async function historySheet(recordId, title, back) {
  openSheet(`<h2>${esc(title)}</h2><div class="hint">Loading…</div>`, null);
  let items;
  try { items = (await MM.makeClient(S.store.cfg.family_url, S.store.cfg.family_token)("history", {record_id: recordId || "", limit: 200})).items; }
  catch (e) { return openSheet(`<h2>${esc(title)}</h2><p class="err">${esc(e.message)}</p><div class="acts"><button value="back" class="btn grow" formnovalidate>Back</button></div>`, async () => back ? back() : closeSheet()); }
  const B = {created: "green", changed: "blue", archived: "red", restored: "amber"};
  openSheet(`<h2>${esc(title)}</h2><p class="hint">Who changed what, and when. Nothing is erased; deleting archives.</p>
    ${items.map(h => `<div class="hist-e"><div class="row"><span><b>${esc(h.member)}</b> <span class="badge ${B[h.action] || "grey"}">${esc(h.action)}</span></span>
      <span class="sub">${esc(dayTime(h.time))}</span></div>
      <div>${esc(datesIn(h.label))}</div>${h.table === "members" ? "" : `<div class="ch">${fmtChanges(h.changes)}</div>`}</div>`).join("") || `<p class="hint">No history yet. Changes appear after they upload.</p>`}
    <div class="acts">${back ? `<button value="back" class="btn" formnovalidate>Back</button>` : ""}<button value="cancel" class="btn grow" formnovalidate>Close</button></div>`,
    async (fd, act) => { if (act === "back") back(); });
}

// ================================================================== FAMILY
function renderFamily() {
  const c = S.store.cfg;
  if (!familyOn()) {
    $("view").innerHTML = `<div class="card"><b>Share Investments &amp; Lending with family</b>
      <p class="hint">Uses the same family Google Sheet as the laptops. Your phone keeps its own copy, works offline and syncs when online.</p>
      <ol class="steps"><li>On your laptop, open Money Manager → 👪 Family → <b>📱 Link a phone</b>. It shows your own Web app URL and access code (the phone uses the same code as your laptop). No laptop? Ask the family manager to <b>Create access code</b> for you.</li>
        <li>Send yourself the <b>Web app URL</b> and the <b>code</b> privately (e.g. WhatsApp "Message yourself").</li><li>Paste both below and tap Connect.</li></ol>
      <form id="cf"><div class="fields">${field("Web app URL", inp("url", c.family_url || "", 'required placeholder="https://script.google.com/…" autocomplete="off"'), "full")}
        ${field("Your access code", inp("token", "", 'required type="password" autocomplete="off" placeholder="64 letters and numbers"'), "full")}</div>
        <div class="err" id="cerr"></div><div class="acts"><button class="btn primary grow" type="submit">Connect</button></div></form></div>
      <p class="hint" style="margin:0 6px">Not sharing yet? The app works on its own too: everything stays on this phone.</p>`;
    $("cf").onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); $("cerr").textContent = "";
      try { await connect(fd.url, fd.token); } catch (ex) { $("cerr").textContent = ex.message; } };
    return;
  }
  const pend = S.store.pendingCount(), mgr = members().find(m => m.role === "admin" && m.active), iManage = !!mgr && mgr.id === c.family_member_id;
  $("view").innerHTML = `<div class="card"><div class="row"><b>Connected as ${esc(c.my_name)}</b><span class="badge ${S.error ? "red" : "green"}">${S.error ? "problem" : "ok"}</span></div>
      <div class="sum2"><div><small>Last synced</small><b>${c.family_last_sync ? esc(dayTime(c.family_last_sync)) : "never"}</b></div>
        <div><small>Waiting to upload</small><b>${pend}</b></div></div>
      ${S.error ? `<p class="err">${esc(S.error)}</p>` : ""}
      <div class="acts" style="margin-top:0"><button class="btn primary grow" id="fs">Sync now</button><button class="btn grow" id="fa">Recent activity</button></div></div>
    ${S.conflicts.length ? `<div class="card" style="border-color:var(--c4)"><b>Changes that were not saved</b><ul class="hint">${S.conflicts.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <button class="btn sm" id="fc">Dismiss</button></div>` : ""}
    <div class="card"><b>Members</b> <span class="sub">${iManage ? "(you manage members)" : mgr ? `(${esc(mgr.name)} manages members)` : "(nobody manages members yet)"}</span>
      ${members().map(m => `<div class="row" style="padding:9px 0;border-bottom:1px solid var(--line);gap:8px"><span style="min-width:0">${esc(m.name)} ${m.id === c.family_member_id ? `<span class="badge blue">you</span>` : ""}
        ${m.role === "admin" ? `<span class="badge">manager</span>` : ""}${m.active ? "" : `<span class="badge grey">disabled</span>`}</span>${iManage ? `<span style="display:flex;gap:6px;flex:none;white-space:nowrap">${m.id !== c.family_member_id ? `<button class="btn sm" data-mset="${esc(m.id)}" data-on="${m.active ? 0 : 1}">${m.active ? "Disable" : "Enable"}</button>` : ""}
        <button class="btn sm" data-mreset="${esc(m.id)}" data-name="${esc(m.name)}">New code</button></span>` : ""}</div>`).join("")}
      ${iManage ? `<form id="af" class="bar" style="margin-top:12px"><input name="name" placeholder="New member's name" required autocomplete="off"><button class="btn" type="submit">Add</button></form>` : ""}</div>
    <button class="btn end" id="fd" style="width:100%">Disconnect this phone</button>`;
  $("fs").onclick = async () => { await syncNow(); render(); toast(S.error ? "⚠ " + S.error : "Synced"); };
  $("fa").onclick = () => historySheet("", "Recent family activity");
  if ($("fc")) $("fc").onclick = () => { S.conflicts = []; render(); };
  $("fd").onclick = async () => { const p = S.store.pendingCount();
    if (!confirm(`Stop sharing on this phone?${p ? ` ${p} change(s) have not uploaded yet and will stay only on this phone.` : ""} Your local copy stays.`)) return;
    Object.assign(S.store.cfg, {family_url: "", family_token: "", family_cursor: 0}); await S.store.save(); S.error = ""; render(); };
  if ($("af")) $("af").onsubmit = async e => { e.preventDefault(); const name = new FormData(e.target).get("name").trim(); if (!name) return;
    try { const r = await familyCall("member_add", {name}); showCode(r.member.name, r.token); } catch (ex) { alert(ex.message); } };
  document.querySelectorAll("[data-mset]").forEach(b => b.onclick = async () => { const on = b.dataset.on === "1";
    if (!on && !confirm("Disable this member? Their code stops working immediately.")) return;
    try { await familyCall("member_set", {id: b.dataset.mset, active: on}); render(); } catch (ex) { alert(ex.message); } });
  document.querySelectorAll("[data-mreset]").forEach(b => b.onclick = async () => {
    if (!confirm(`Make a new access code for ${b.dataset.name}? The old one stops working.`)) return;
    try { const r = await familyCall("member_reset", {id: b.dataset.mreset}); showCode(r.member.name, r.token); } catch (ex) { alert(ex.message); } });
}
async function familyCall(action, payload) {
  const call = MM.makeClient(S.store.cfg.family_url, S.store.cfg.family_token), r = await call(action, payload);
  S.store.cfg.family_members = (await call("members")).members; await S.store.save(); return r;
}
function showCode(name, token) {
  openSheet(`<h2>Access code for ${esc(name)}</h2><p class="hint">Give it only to ${esc(name)}, privately. Shown only once. Send the Web app URL along with it.</p>
    <div class="fields"><label class="full"><input id="codeBox" value="${esc(token)}" readonly style="font-family:monospace;font-size:13px"></label></div>
    <div class="acts"><button value="share" class="btn" formnovalidate>Share…</button><button value="copy" class="btn" formnovalidate>Copy</button><button value="cancel" class="btn primary grow" formnovalidate>Done</button></div>`,
    async (fd, act) => {
      const text = `Money Manager access for ${name}\nWeb app URL: ${S.store.cfg.family_url}\nAccess code: ${token}`;
      if (act === "share" && navigator.share) return navigator.share({text}).catch(() => {});
      try { await navigator.clipboard.writeText(act === "share" ? text : token); toast("Copied"); } catch { $("codeBox").select(); document.execCommand("copy"); toast("Copied"); }
    });
  render();
}
async function connect(url, token) {
  const call = MM.makeClient(url, token), me = await call("whoami");
  if (me.kind === "expenses" || !me.member) throw new Error("That's your PRIVATE expenses address. Link it in the Expenses tab; here, use the family sheet's address.");
  const c = S.store.cfg, same = c.family_url === MM.checkUrl(url) && c.family_member_id === me.member.id, oldName = c.my_name || "Me";
  Object.assign(c, {family_url: MM.checkUrl(url), family_token: token.trim(), family_member_id: me.member.id, my_name: me.member.name,
    family_members: me.members || [], family_cursor: same ? c.family_cursor || 0 : 0});
  // entries made before connecting were stamped with the old name
  for (const t of Object.keys(MM.TABLES)) S.store.rows(t).forEach(r => ["created_by", "updated_by", "owner"].forEach(k => { if (r[k] === oldName || r[k] === "Me") r[k] = me.member.name; }));
  await S.store.save();
  toast(`Connected as ${me.member.name}`);
  await syncNow();
  go("lending");
}

// ================================================================== windows about money taken, and the Summary page (connect.js)
const MC = MMConnect({esc, inr, pct, d8, field, inp, sel, dl, tagsOf, uniq, toast, today, short, ownerOf, moneyOf, familyOn, close: closeSheet,
  h: "h2", btn: "btn", grid: "fields", foot: "acts", sum: "sum2", meta: metaLine, history: historySheet,
  open(html, onSubmit, onReady, about) { sheetNext = about || null; openSheet(html, onSubmit, onReady); },
  load: async d => S.store.connections(d || notPast()),
  editInv: i => invSheet(i), openLoan: loanDetail, newLoan: (prefill, after) => loanSheet(null, prefill, after),
  api: {taking: d => commit(() => S.store.saveTaking(d)), payback: d => commit(() => S.store.savePayback(d)), link: d => commit(() => S.store.saveLink(d)),
    del: (table, id) => commit(() => S.store.deleteEntry(table, id)), renew: (id, renew) => commit(() => S.store.setRenew(id, renew)),
    renewal: d => commit(() => S.store.saveRenewal(d)), closeInv: d => commit(() => S.store.closeInvestment(d)), reopenInv: id => commit(() => S.store.reopenInvestment(id))}});

// ================================================================== MORE (settings, backup, lock)
function renderMore() {
  const c = S.store.cfg;
  const xs = S.ex.settings();
  const th = window.MMTheme ? MMTheme.get() : "auto";
  $("view").innerHTML = `
    <button class="item" id="goFam"><i class="av" style="--a:var(--c1)">👪</i><div class="ib"><div class="row"><span class="t">Family</span><span class="badge ${familyOn() ? (S.error ? "red" : "green") : "grey"}">${familyOn() ? (S.error ? "problem" : "sharing") : "not shared"}</span></div>
      <div class="sub">${familyOn() ? `Connected as ${esc(c.my_name)}. Members, sync and activity` : "Share investments and lending with your family"}</div></div></button>
    <div class="card"><b>Theme</b><p class="hint">Every theme has a light and a dark version (left / right in each preview).</p>
      <div id="thmPick">${window.MMTheme ? MMTheme.pickerHtml() : ""}</div>
      <p class="hint" style="margin-top:14px">Light or dark: Automatic follows your phone's setting.</p>
      <div class="seg" id="thSeg" style="margin:0">${[["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${th === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
    <div class="card"><b>Display</b>${window.MMDisplay ? MMDisplay.html("btn sm") : ""}</div>
    <div class="card"><b>Expenses (private)</b>${S.ex.linked()
      ? `<p class="hint">Linked to your own "My expenses" sheet · ${Object.keys(S.ex.tx).length} transactions. Settings below apply on all your devices.</p>
        <form id="xsf"><div class="fields">${field("Bank alert senders (comma separated)", inp("senders", (xs.senders || []).join(", ")), "full")}
          ${field("Family names (payments to them = family transfers)", inp("family", (xs.family_keywords || []).join(", "), 'placeholder="e.g. surname"'), "full")}
          ${field("“Large payment” above (₹)", inp("thr", xs.large_threshold, 'inputmode="numeric"'), "full")}</div>
          <div class="err" id="xsErr"></div><div class="acts"><button class="btn primary">Save</button><button type="button" class="btn end" id="xUnlink">Unlink this phone</button></div></form>`
      : `<p class="hint">Not linked. Open the Expenses tab to link your private "My expenses" sheet.</p>`}</div>
    ${familyOn() ? "" : `<div class="card"><b>Your name</b><p class="hint">Shown as "who added" on entries. When you connect to the family sheet, your member name is used.</p>
      <form id="nf" class="bar"><input name="n" value="${esc(c.my_name || "")}" placeholder="Your name"><button class="btn">Save</button></form></div>`}
    <div class="card"><b>Values as of</b><p class="hint">See balances and FD values on any date (default: today).</p>
      <div class="bar"><input type="date" id="asofI" value="${esc(S.asof || today())}"><button class="btn" id="asofR">Today</button></div></div>
    <div class="card"><b>App lock</b><p class="hint">${c.lock ? "On: a PIN is needed to open the app." : "Off. Set a PIN so others can't open your money details."}</p>
      <div class="acts" style="margin-top:0">${c.lock ? `<button class="btn end" id="lkOff">Turn off</button><button class="btn" id="lkChange">Change PIN</button>${c.lock.cred ? "" : `<button class="btn" id="lkBio">Add fingerprint / Face ID</button>`}`
        : `<button class="btn primary" id="lkOn">Set a PIN</button>`}</div></div>
    <div class="card"><b>Export &amp; backup</b><p class="hint">CSV files open in Excel or Sheets. A backup holds all Investments &amp; Lending (same file as the laptop's Backup button).</p>
      <div class="acts" style="margin-top:0"><button class="btn" id="exL">Loans CSV</button><button class="btn" id="exI">Investments CSV</button><button class="btn" id="bk">Backup</button><button class="btn" id="rs">Restore…</button></div></div>
    <div class="card"><b>About</b><p class="hint">Money Manager ${APP_VERSION} · data stays on this phone${familyOn() ? " and in your family Google Sheet" : ""}. Interest: FDs compound as chosen; lending is simple interest per day (2%/month = 24%/year) unless you choose compound for a loan.</p></div>`;
  $("goFam").onclick = () => go("family");
  $("thSeg").onclick = e => { const b = e.target.closest("button"); if (!b || !window.MMTheme) return;
    MMTheme.set(b.dataset.v); $("thSeg").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); };
  $("thmPick").onclick = e => { const b = e.target.closest(".thm"); if (b && window.MMTheme) { MMTheme.setStyle(b.dataset.s); toast(`${b.querySelector("b").textContent.replace(" ✓", "")} theme`, 1500); } };
  if ($("xsf")) $("xsf").onsubmit = async e => { e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target)), split = v => v.split(",").map(s => s.trim()).filter(Boolean);
    try {
      const snd = split(fd.senders), thr = Number(fd.thr);
      if (!snd.length || snd.some(s => !/^[^\s@]+@[^\s@]+$/.test(s))) throw new Error("Senders must be email addresses, separated by commas");
      if (!(thr >= 0)) throw new Error("Enter an amount");
      const cur = S.ex.settings();
      if (snd.join() !== (cur.senders || []).join()) S.ex.setSetting("senders", snd);
      if (split(fd.family).join() !== (cur.family_keywords || []).join()) S.ex.setSetting("family_keywords", split(fd.family));
      if (thr !== Number(cur.large_threshold)) S.ex.setSetting("large_threshold", thr);
      await S.ex.save(); toast("Saved"); scheduleExSync(500);
    } catch (ex2) { $("xsErr").textContent = ex2.message; } };
  if ($("xUnlink")) $("xUnlink").onclick = async () => {
    const p = S.ex.pendingCount();
    if (!confirm(`Unlink expenses from this phone? Its copy of your expenses is removed from this phone.${p ? ` ${p} change(s) not uploaded yet will be lost.` : ""} Your "My expenses" sheet keeps everything.`)) return;
    S.ex = new MM.ExpenseStore(null, S.exPersist.save); await S.ex.save(); toast("Expenses unlinked"); render(); };
  if ($("nf")) $("nf").onsubmit = async e => { e.preventDefault(); c.my_name = new FormData(e.target).get("n").trim(); await S.store.save(); toast("Saved"); };
  $("asofI").onchange = e => { S.asof = e.target.value === today() ? "" : e.target.value; toast(`Values shown as of ${d8(asof())}`); };
  $("asofR").onclick = () => { S.asof = ""; render(); };
  if ($("lkOn")) $("lkOn").onclick = () => setPin();
  if ($("lkChange")) $("lkChange").onclick = () => setPin();
  if ($("lkOff")) $("lkOff").onclick = async () => { if (!confirm("Turn off the app lock?")) return; delete c.lock; await S.store.save(); render(); };
  if ($("lkBio")) $("lkBio").onclick = addBiometric;
  $("exL").onclick = () => { const r = filteredLoans(S.store.listLoans(asof()));
    shareCsv(`lending_${asof()}.csv`, ["Borrower", "Middleman", "Whose money", "Lent on", "Amount lent", "Rate", "Per", "Outstanding", "Interest due", "Total due", "Interest received", "Last payment", "Status", "Tags", "Notes", "Linked to FDs", "Bank's interest", "Profit", "Interest type"],
      r.map(l => [l.borrower, l.middleman, ownerOf(l), l.start_date, l.lent, l.rate, l.rate_unit, l.outstanding, l.interest_due, l.total_due, l.interest_paid, l.last_payment || "", l.status, l.tags, l.notes, l.linked, l.bank_interest, l.profit, l.interest_method])); };
  $("exI").onclick = () => { const r = filteredInv(S.store.listInvestments(asof()));
    shareCsv(`investments_${asof()}.csv`, ["Type", "Name", "Bank", "Holder", "Whose money", "Amount", "Rate %", "Compounding", "Start", "Maturity", "Value today", "Interest so far", "At maturity", "Status", "Tags", "FD number", "Renewed", "Owed to bank"],
      r.map(i => [i.kind, i.name, i.institution, i.holder, ownerOf(i), i.principal, i.rate_now, i.compounding, i.start_date, i.matures_on || "", i.value_today, i.interest_earned, i.maturity_value ?? "", invState(i), i.tags, i.fd_number_now, i.renewed, i.owed])); };
  $("bk").onclick = () => shareFile(`investments_lending_backup_${today()}.json`, JSON.stringify(S.store.backup(), null, 1), "application/json");
  $("rs").onclick = restoreFlow;
}
async function shareFile(name, text, type) {
  name = datesIn(name.replace(/_/g, " ")).replace(/ /g, "_");
  const file = new File([text], name, {type});
  if (navigator.canShare && navigator.canShare({files: [file]})) { try { await navigator.share({files: [file], title: name}); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = Object.assign(document.createElement("a"), {href: URL.createObjectURL(file), download: name});
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function shareCsv(name, headers, rows) {
  const q = v => { let s = String(v ?? "");
    if (typeof v === "string" && (/^[=+@\t\r]/.test(s) || (s[0] === "-" && !/^-\d+(\.\d+)?$/.test(s)))) s = "'" + s;  // text that Excel/Sheets would run as a formula (also "-1+…")
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return shareFile(name, "﻿" + [headers, ...rows].map(r => r.map(x => q(/^\d{4}-\d\d-\d\d$/.test(x) ? dmy(x) : x)).join(",")).join("\r\n"), "text/csv");
}
function restoreFlow() {
  openSheet(`<h2>Restore from backup</h2><p class="hint">Loads a file made with the <b>Backup</b> button here or on the laptop: investments, LD/AD loans on them, loans and all payments.</p>
    ${MC.restoreChoice()}<div class="err" role="alert"></div><div class="acts"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="ok" class="btn primary grow">Choose file…</button></div>`,
    async fd => {  // not waiting for the file: closing the file picker without choosing must leave the buttons usable
      const i = Object.assign(document.createElement("input"), {type: "file", accept: ".json,application/json"}), err = $("sheetForm").querySelector(".err");
      i.onchange = async () => { const f = i.files[0]; if (!f) return; err.textContent = "";
        try { await loadBackup(await f.text(), fd.mode); } catch (e) { err.textContent = e.message || "That file is not a valid backup"; } };
      i.click();
    });
}
async function loadBackup(text, mode) {
  let data; try { data = JSON.parse(text); } catch (e) { throw new Error("That file is not a backup made by this app."); }
  if (mode === "replace" && !confirm(MC.replaceWarning(data, S.store.listInvestments().length, S.store.listLoans().length))) return;
  const n = await commit(() => S.store.restore(data, mode)); closeSheet();
  toast(`Restored ${n.investments} investments, ${n.loans} loans, ${n.loan_payments} payments`);
}

// ---- app lock: PIN (hashed) + optional fingerprint / Face ID (device check only)
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
function setPin() {
  openSheet(`<h2>Set a PIN</h2><p class="hint">4–8 digits. It locks the app on this phone; it is not your family access code.</p><div class="fields">
    ${field("New PIN", inp("p1", "", 'type="password" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="new-password"'))}
    ${field("Repeat PIN", inp("p2", "", 'type="password" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="new-password"'))}</div>
    <div class="err"></div><div class="acts"><button value="cancel" class="btn" formnovalidate>Cancel</button><button value="ok" class="btn primary grow">Save PIN</button></div>`,
    async fd => { if (!/^\d{4,8}$/.test(fd.p1)) throw new Error("Use 4 to 8 digits"); if (fd.p1 !== fd.p2) throw new Error("The two PINs don't match");
      const salt = MM.newId(); S.store.cfg.lock = Object.assign(S.store.cfg.lock || {}, {salt, hash: await sha(salt + fd.p1), len: fd.p1.length}); await S.store.save(); closeSheet(); toast("App lock on"); render(); });
}
async function addBiometric() {
  try {
    if (!window.PublicKeyCredential || !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return alert("This phone or browser doesn't offer fingerprint / Face ID for web apps. The PIN still works.");
    const cred = await navigator.credentials.create({publicKey: {challenge: crypto.getRandomValues(new Uint8Array(32)), rp: {name: "Money Manager"},
      user: {id: crypto.getRandomValues(new Uint8Array(16)), name: myName(), displayName: myName()}, pubKeyCredParams: [{type: "public-key", alg: -7}, {type: "public-key", alg: -257}],
      authenticatorSelection: {authenticatorAttachment: "platform", userVerification: "required"}, timeout: 60000}});
    S.store.cfg.lock.cred = btoa(String.fromCharCode(...new Uint8Array(cred.rawId))); await S.store.save(); toast("Fingerprint / Face ID added"); render();
  } catch (e) { if (e.name !== "NotAllowedError") alert("Couldn't add it: " + e.message); }
}
let pinBuf = "", hiddenAt = 0, pinFails = 0, pinWaitUntil = 0;
function showLock() {
  const L = S.store.cfg.lock; if (!L) return;
  pinBuf = ""; $("lock").classList.remove("hidden"); drawDots();
  $("pad").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => `<button type="button" class="${k === "" ? "blank" : ""}" data-k="${k}">${k}</button>`).join("");
  $("bioBtn").classList.toggle("hidden", !L.cred);
  if (L.cred) tryBio();
}
function drawDots() { const n = S.store.cfg.lock?.len || Math.max(4, pinBuf.length);
  $("dots").innerHTML = Array.from({length: n}, (_, i) => `<i class="${i < pinBuf.length ? "f" : ""}"></i>`).join(""); }
function pinMsg(t) { $("lockMsg").textContent = t; }
$("pad").onclick = async e => { const b = e.target.closest("button"); if (!b || b.dataset.k === "") return;
  if (Date.now() < pinWaitUntil) return pinMsg(`Too many wrong tries. Wait ${Math.ceil((pinWaitUntil - Date.now()) / 1000)} s.`);
  if (b.dataset.k === "⌫") pinBuf = pinBuf.slice(0, -1); else if (pinBuf.length < 8) pinBuf += b.dataset.k;
  drawDots();
  const L = S.store.cfg.lock, full = L.len || 8, tryNow = pinBuf;  // older locks have no stored length: check from 4 digits up to 8
  if (tryNow.length < 4 || (tryNow.length < full && L.len)) return;
  if ((await sha(L.salt + tryNow)) === L.hash) { pinFails = 0; pinMsg(""); return unlock(); }
  if (tryNow.length < full || pinBuf !== tryNow) return;
  pinFails++; $("dots").classList.add("shake");
  if (pinFails % 5 === 0) pinWaitUntil = Date.now() + 30000;
  pinMsg(pinFails % 5 === 0 ? "Too many wrong tries. Wait 30 s." : "Wrong PIN");
  setTimeout(() => { $("dots").classList.remove("shake"); pinBuf = ""; drawDots(); }, 350); };
async function tryBio() {
  try { const L = S.store.cfg.lock, id = Uint8Array.from(atob(L.cred), c => c.charCodeAt(0));
    await navigator.credentials.get({publicKey: {challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{type: "public-key", id}], userVerification: "required", timeout: 60000}});
    unlock(); } catch (e) { /* fall back to PIN */ }
}
$("bioBtn").onclick = tryBio;
$("forgotBtn").onclick = async () => {
  const p = S.store.pendingCount();
  if (!confirm(`Forgot your PIN? You can erase this phone's copy and start again.${familyOn() ? " Shared data comes back when you reconnect with your access code." : " Without family sharing, data on this phone is lost unless you have a backup."}${p ? `\n\n${p} change(s) were not uploaded yet and will be lost.` : ""}\n\nErase this phone's copy?`)) return;
  S.store = new MM.Store(null, S.persist.save); await S.store.save();
  S.ex = new MM.ExpenseStore(null, S.exPersist.save); await S.ex.save();  // expenses come back when you link again
  $("lock").classList.add("hidden"); go("family");
};
function unlock() { $("lock").classList.add("hidden"); pinBuf = ""; }
function onReturn() {
  if (document.hidden || !S.store) return;  // not loaded yet: start() syncs anyway
  if (S.store?.cfg.lock && Date.now() - hiddenAt > 60000 && hiddenAt) showLock();
  hiddenAt = 0;
  scheduleSync(300);  // back in the app: get the family's changes now
  scheduleExSync(300);  // and what I changed on the laptop (plus new bank emails when 10 minutes have passed)
}
document.addEventListener("visibilitychange", () => { if (document.hidden) { hiddenAt = Date.now(); return; } onReturn(); });
// iPhone home-screen apps don't always report "visible again", so also listen for these.
addEventListener("pageshow", onReturn);
addEventListener("focus", onReturn);
addEventListener("online", () => { scheduleSync(300); scheduleExSync(600); });

// ================================================================== start
async function start() {
  S.persist = MM.idbPersistence();
  let state = null;
  try { state = await S.persist.load(); } catch (e) { console.warn("storage", e); }
  S.store = new MM.Store(state, S.persist.save);
  S.exPersist = MM.idbPersistence("money-manager", "expenses");
  let exState = null;
  try { exState = await S.exPersist.load(); } catch (e) { console.warn("storage", e); }
  S.ex = new MM.ExpenseStore(exState, S.exPersist.save);
  if (!navigator.storage?.persisted || !(await navigator.storage.persisted())) navigator.storage?.persist?.().catch(() => {});
  // Home-screen icons keep the address they were added with (older ones say "#lending"), so a fresh open ignores it. A reload stays on its page.
  let h = location.hash.slice(1);
  try { if (!sessionStorage.getItem("mm_open")) h = ""; sessionStorage.setItem("mm_open", "1"); } catch (e) { h = ""; }
  S.view = TITLES[h] ? h : S.ex.linked() ? "expenses" : (S.store.listLoans().length || !S.store.listInvestments().length ? "lending" : "investments");
  history.replaceState(null, "", "#" + S.view);
  render();
  addEventListener("hashchange", () => { const v = location.hash.slice(1); if (TITLES[v] && v !== S.view) go(v); });
  if (S.store.cfg.lock) showLock();
  if (familyOn()) syncNow();
  if (S.ex.linked()) exSyncNow();
  setInterval(() => { if (!document.hidden) syncNow(); }, 30000);  // while the app is open, check the family sheet every 30 seconds
  setInterval(() => { if (!document.hidden && S.ex.linked() && !S.exSyncing) exSyncNow(scanDue()); }, 30000);  // my other devices' changes; bank emails every 10 minutes
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
window.MMApp = {state: S, syncNow, render, connect};  // for tests
start();
})();
