/* Money Manager – how investments, money taken from them and lending connect: their windows and the Summary page.
 * One file for both apps: the laptop serves a copy of this exact file (test_finance.py checks they are the same).
 * The app passes `ui`: its own dialog, form helpers and data calls. All numbers come from finance_core.py / core.js.
 */
(function (root) {
"use strict";
const METHODS = [["yearly", "Yearly"], ["half-yearly", "Half-yearly"], ["quarterly", "Quarterly"],
  ["monthly", "Monthly"], ["simple", "Simple interest"]];
const METHOD_WORD = {yearly: "compounded yearly", "half-yearly": "compounded half-yearly", quarterly: "compounded quarterly", monthly: "compounded monthly", simple: "simple interest"};
const PER_YEAR = {yearly: 1, "half-yearly": 2, quarterly: 4, monthly: 12, simple: 0};
// Colour follows the thing, on every chart here: deposits, lending, the bank.
const C_FD = "var(--c3)", C_LEND = "var(--c7)", C_BANK = "var(--c2)", C_OWN = "var(--c1)", C_REST = "var(--rest)";

const CSS = `
.mc-h{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:18px 0 6px;font-size:14.5px;font-weight:700}
.mc-h .r{font-variant-numeric:tabular-nums;white-space:nowrap}
.mc-list{border-top:1px solid var(--line-2)}
.mc-row{display:flex;align-items:flex-start;gap:12px;padding:10px 0;border-bottom:1px solid var(--line-2);min-width:0}
.mc-row>.m{flex:1;min-width:0;overflow-wrap:anywhere}.mc-row .n{flex:none;text-align:right;font-variant-numeric:tabular-nums;max-width:55%}
.mc-row b{font-weight:650}.mc-sub{font-size:12.5px;color:var(--muted);line-height:1.45}.mc-row .n .mc-sub{white-space:normal}
.mc-tap{cursor:pointer}.mc-tap:hover{background:var(--hover)}.mc-tap:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.mc-x{border:0!important;background:none!important;box-shadow:none!important;color:var(--critical)!important;padding:4px 8px!important;font-size:15px;cursor:pointer;flex:none;min-height:0}
.mc-pos{color:color-mix(in oklab,var(--good) 82%,var(--ink))}.mc-neg{color:color-mix(in oklab,var(--critical) 85%,var(--ink))}
.mc-ask{border:1px solid color-mix(in srgb,var(--c4) 60%,var(--line-2));background:color-mix(in srgb,var(--c4) 12%,transparent);border-radius:14px;padding:12px 14px;margin:10px 0}
.mc-ask .b{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.mc-when{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;font-size:13.5px;margin:4px 0 0}
.mc-when input{font:inherit;font-size:16px;color:var(--ink);background:var(--surface-2);border:1px solid var(--line-2);border-radius:10px;padding:7px 9px;max-width:100%;min-width:0}
.mc-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:8px;margin:0 0 14px}
.mc-filters select,.mc-per{font:inherit;font-size:14px;color:var(--ink);background-color:var(--t-input-bg,var(--surface));border:1px solid var(--line-2);border-radius:12px;padding:10px 12px;min-width:0;width:100%}
.mc-per{width:auto;padding:7px 10px;max-width:100%}
.mc-page{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;padding-bottom:20px}.mc-page .card{margin:0;min-width:0}.mc-col{display:contents}
.mc-o1{order:1}.mc-o2{order:2}.mc-o3{order:3}.mc-o4{order:4}.mc-o5{order:5}.mc-o6{order:6}
.mc-page h2{font-size:16px;font-weight:700;letter-spacing:-.01em;margin:0 0 4px}
.mc-hero{background:var(--t-hero-bg,var(--hero));color:var(--t-hero-ink,#fff);border:var(--t-hero-border,0);border-radius:18px;padding:20px 22px;box-shadow:var(--t-hero-shadow,var(--shadow));min-width:0}
.mc-hero .l{font-size:13.5px;font-weight:600;opacity:.88}.mc-hero .v{font-size:clamp(28px,8.5vw,42px);font-weight:750;letter-spacing:-.03em;font-variant-numeric:tabular-nums;line-height:1.15;margin:4px 0 14px;overflow-wrap:anywhere}
.mc-eq{display:grid;gap:7px;border-top:1px solid color-mix(in srgb,currentColor 28%,transparent);padding-top:12px;font-size:14px}
.mc-eq div{display:flex;justify-content:space-between;gap:14px}.mc-eq b{font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.mc-fd{border:1px solid var(--line-2);border-radius:14px;padding:4px 12px 10px;margin-top:10px;min-width:0}.mc-fd>.mc-row{border-bottom:0}
.mc-br{margin-left:8px;border-left:2px solid var(--line-2);padding-left:14px;min-width:0}
.mc-br>.mc-row{border-bottom:0;padding:7px 0;position:relative}.mc-br>.mc-row::before{content:"";position:absolute;left:-14px;top:18px;width:11px;border-top:2px solid var(--line-2)}
.mc-bar{display:flex;gap:2px;height:14px;margin:12px 0 10px}.mc-bar i{display:block;min-width:4px;border-radius:4px}
.mc-leg{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--ink-2)}.mc-leg i,.mc-dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px}
.mc-leg b{color:var(--ink);font-variant-numeric:tabular-nums}
.mc-ctl{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin:8px 0 12px}
.mc-seg{display:inline-flex;gap:2px;padding:3px;border-radius:12px;background:var(--chip);border:1px solid var(--line);max-width:100%}
.mc-seg span{padding:6px 12px;border-radius:9px;font-size:13px;font-weight:600;color:var(--ink-2);cursor:pointer}.mc-seg span[aria-pressed=true]{background:var(--raise,var(--surface));color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.18)}
.mc-seg span:focus-visible{outline:2px solid var(--accent)}
.mc-scroll{overflow-x:auto;position:relative}.mc-scroll table{width:100%;border-collapse:collapse;font-size:13px}
.mc-scroll th,.mc-scroll td{padding:7px 6px;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;border-bottom:1px solid var(--line)}
.mc-scroll th{font-size:12px;font-weight:600;color:var(--muted)}.mc-scroll th:first-child,.mc-scroll td:first-child{text-align:left;padding-left:0}.mc-scroll tfoot td{font-weight:700;border-top:1px solid var(--line-2);border-bottom:0}
.mc-chart svg{display:block;width:100%;height:auto}.mc-chart text{font-size:11px;fill:var(--muted)}
.mc-find{font:inherit;font-size:16px!important;width:100%;box-sizing:border-box;margin:0 0 8px!important;color:var(--ink);background-color:var(--t-input-bg,var(--surface-2));border:1px solid var(--line-2);border-radius:12px;padding-top:10px;padding-bottom:10px}.sheet .mc-find{padding-left:14px;padding-right:14px;-webkit-appearance:none;appearance:none}.mc-find:focus{outline:2px solid var(--accent);outline-offset:1px}
.mc-pick{max-height:max(96px,min(300px,46vh,calc(92vh - 300px)));overflow-y:auto;overscroll-behavior:contain;border:1px solid var(--line-2);border-radius:12px}
.mc-pick .mc-opt{display:flex;flex-direction:row;flex-wrap:nowrap;align-items:center;justify-content:flex-start;gap:11px;padding:10px 12px;margin:0;cursor:pointer;font-size:14.5px;font-weight:500;color:var(--ink);border-bottom:1px solid var(--line);max-width:none}
.mc-pick .mc-opt:last-of-type{border-bottom:0}.mc-pick .mc-opt[hidden]{display:none}.mc-pick .mc-opt:hover{background:var(--hover)}
.mc-pick .mc-opt:has(input:checked){background:color-mix(in oklab,var(--accent) 12%,transparent)}.mc-pick .mc-opt:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:-2px}
.mc-pick input{flex:none;width:19px;height:19px;margin:0;accent-color:var(--accent)}.mc-pick .nm{flex:1;min-width:0;overflow-wrap:anywhere}.mc-pick .ct{flex:none;font-size:12.5px;color:var(--ink-2);font-weight:500}
.mc-none{padding:14px 12px;font-size:13.5px;color:var(--ink-2)}
.mc-mode{align-items:flex-start!important;gap:12px!important;padding:12px 14px!important;text-align:left}.mc-mode input[type=radio]{flex:none;width:20px!important;height:20px!important;margin:1px 0 0!important;padding:0;accent-color:var(--accent);box-shadow:none!important}
.mc-mode span{flex:1;min-width:0;font-size:14px;font-weight:500;line-height:1.45;color:var(--ink)}.mc-mode small{display:block;font-size:12.5px;font-weight:500;color:var(--ink-2);margin-top:2px}.mc-mode:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}.mc-mode input:focus-visible{outline:none!important}@media(max-height:480px) and (min-width:600px){.mc-mode{grid-column:auto!important}}
.mc-page details>summary{cursor:pointer;font-weight:600;font-size:13.5px;margin-top:12px;color:var(--ink-2)}
@media(max-width:480px){.mc-scroll table{font-size:12px}.mc-scroll th,.mc-scroll td{padding:7px 2px}.mc-scroll th{font-size:11.5px}}
/* Summary: principal and interest, side by side. Solid = principal, outlined tint = interest, in the colour of the thing. */
.mc-key{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--ink-2);margin:2px 0 4px}.mc-key i{display:inline-block;width:18px;height:10px;border-radius:3px;margin-right:7px;--k:var(--ink-2)}
.mc-p{background:var(--k)}.mc-i{background:color-mix(in srgb,var(--k) 30%,transparent);box-shadow:inset 0 0 0 1.5px var(--k)}
.mc-tb{display:grid;gap:0}.mc-tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;padding:16px 0;border-top:1px solid var(--line-2);align-items:center}
.mc-tr:first-child{border-top:0}.mc-tr .nm{font-size:15px;font-weight:700;min-width:0}.mc-tr .nm small{display:block;font-size:12.5px;font-weight:500;color:var(--ink-2)}
.mc-tr .c{font-variant-numeric:tabular-nums;font-size:16px;font-weight:650;min-width:0}.mc-tr .c small{display:block;font-size:12.5px;font-weight:500;color:var(--ink-2)}.mc-tr .t{text-align:right;font-size:18px;font-weight:750;letter-spacing:-.01em}
.mc-tr .nm{order:1}.mc-tr .t{order:2}.mc-tr .br{order:3;grid-column:1/-1;margin:6px 0}.mc-tr .c.p{order:4}.mc-tr .c.i{order:5;text-align:right}.mc-tr .of{order:6;grid-column:1/-1}
.mc-tr.sum{border-top:2px solid var(--line-2);padding-bottom:4px}.mc-tr.sum .br{display:none}.mc-tr.hd{display:none}
.mc-br2{display:flex;gap:2px;height:18px;min-width:0}.mc-br2 i{display:block;min-width:3px;border-radius:4px}.mc-br2.s{height:10px;margin-top:7px}.mc-br2.s i{border-radius:3px}
.mc-of{display:grid;gap:5px;margin:4px 0 0;padding:9px 12px;border-radius:12px;background:color-mix(in srgb,var(--ink) 5%,transparent);font-size:13.5px}.mc-of div{display:flex;justify-content:space-between;gap:12px;color:var(--ink-2)}.mc-of b{color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.mc-flow{margin:10px 0 4px}.mc-flow svg{display:block;width:100%;height:auto}.mc-flow text{font-size:12.5px;fill:var(--ink)}.mc-flow .v{font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
.mc-who{display:block;padding:11px 0;border-bottom:1px solid var(--line-2)}.mc-who .l{display:flex;justify-content:space-between;gap:12px}.mc-who .l span{min-width:0;overflow-wrap:anywhere;font-weight:650}.mc-who .l b{font-variant-numeric:tabular-nums;white-space:nowrap}
@container mcsum (min-width:780px){.mc-tr{grid-template-columns:190px minmax(0,1fr) 128px 118px 132px;gap:4px 18px}.mc-tr .nm,.mc-tr .br,.mc-tr .c.p,.mc-tr .c.i,.mc-tr .t{order:0}.mc-tr .br{grid-column:auto;margin:0}.mc-tr .c{text-align:right}.mc-tr .c small{display:none}
.mc-tr.hd{display:grid;padding:4px 0 8px;font-size:12.5px;font-weight:600;color:var(--ink-2);text-align:right}.mc-tr.hd+.mc-tr{border-top:1px solid var(--line-2)}.mc-tr.sum .br{display:block}.mc-tr .of{grid-column:2/4}.mc-of{margin-right:-12px}.mc-br2{height:22px}.mc-br2.s{height:10px}}
@container mcsum (min-width:680px){.mc-eq{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.mc-eq div{display:block}.mc-eq b{display:block;font-size:17px;margin-top:2px}}
/* Wide: two independent columns, so a short card never leaves a hole beside a tall one. Narrow: one column, in reading order. */
:has(>.mc-page){container:mcsum/inline-size}
@container mcsum (min-width:800px){.mc-page{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}.mc-page>.w{grid-column:1/-1}.mc-col{display:flex;flex-direction:column;gap:14px;min-width:0}}
`;

/* ------------------------------------------------------------------ dates: always DD-MM-YYYY
 * A browser's own date box shows the date in the computer's language (English US = month first). Every date box in
 * both apps is shown instead as a text box in DD-MM-YYYY with a calendar button. The original box stays in the form,
 * invisible, under the calendar button: it keeps the name, the value (YYYY-MM-DD), min/max, required and its events,
 * so the code around it works as before. Typing works too: 25122026, 25-12-2026, 25/12/2026 (and 25/12/26 on leaving). */
(function () {
  if (typeof document === "undefined" || typeof HTMLInputElement === "undefined") return;
  const pad = n => String(n).padStart(2, "0");
  const toDmy = iso => /^\d{4}-\d\d-\d\d$/.test(iso || "") ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : "";
  /** "" = empty, null = not a date, else YYYY-MM-DD. Two-digit years only when `loose` (on leaving the box). */
  function parse(t, loose) {
    t = String(t || "").trim(); if (!t) return "";
    const m = t.match(loose ? /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/ : /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/) || t.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (!m) return null;
    const d = +m[1], mo = +m[2], y = m[3].length === 2 ? 2000 + +m[3] : +m[3], x = new Date(y, mo - 1, d);
    return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  function enhance(n) {
    if (n.dataset.dmy || !n.parentNode) return;
    n.dataset.dmy = "1";
    const w = document.createElement("span"), t = document.createElement("input"), ic = document.createElement("span");
    w.className = "dmy"; ic.className = "dmy-i"; ic.setAttribute("aria-hidden", "true");
    t.className = ("dmy-t " + n.className).trim(); t.placeholder = "DD-MM-YYYY"; t.setAttribute("inputmode", "numeric");
    t.autocomplete = "off"; t.size = 10; t.maxLength = 10; t.required = n.required; t.disabled = n.disabled;
    t.setAttribute("aria-label", n.getAttribute("aria-label") || (n.closest("label") ? "" : "Date") || "Date");
    if (!t.getAttribute("aria-label")) t.removeAttribute("aria-label");
    if (n.getAttribute("style")) t.setAttribute("style", n.getAttribute("style"));
    if (n.title) t.title = n.title;
    n.parentNode.insertBefore(w, n); w.append(t, ic, n);
    n.classList.add("dmy-n"); n.tabIndex = -1; n.setAttribute("aria-hidden", "true"); n.removeAttribute("autofocus");

    Object.defineProperty(n, "value", {configurable: true, get() { return proto.get.call(n); }, set(v) { proto.set.call(n, v); show(); }});
    const fire = type => n.dispatchEvent(new Event(type, {bubbles: true}));
    const check = iso => { t.setCustomValidity(iso === null ? "Type the date as DD-MM-YYYY" : iso && n.min && iso < n.min ? `Choose ${toDmy(n.min)} or later` : iso && n.max && iso > n.max ? `Choose ${toDmy(n.max)} or earlier` : ""); };
    const show = () => { const v = proto.get.call(n); t.value = toDmy(v); check(v); };
    t.addEventListener("input", e => { e.stopPropagation(); const iso = parse(t.value, false); check(iso);
      if (iso !== null && iso !== proto.get.call(n)) { proto.set.call(n, iso); fire("input"); } });
    t.addEventListener("change", e => { e.stopPropagation(); const iso = parse(t.value, true); check(iso);
      if (iso === null) return; const was = proto.get.call(n); proto.set.call(n, iso); t.value = toDmy(iso); check(iso); if (was !== iso) fire("input"); fire("change"); });
    t.addEventListener("keydown", e => { if (e.key === "ArrowDown" && e.altKey) { e.preventDefault(); try { n.showPicker(); } catch (x) { /* older browser */ } } });
    n.addEventListener("input", show); n.addEventListener("change", show);
    n.addEventListener("click", () => { try { n.showPicker(); } catch (x) { /* the browser opens its own picker */ } });
    n.addEventListener("invalid", () => t.focus());
    show();
  }
  const scan = root => { if (root.matches && root.matches('input[type="date"]')) enhance(root); if (root.querySelectorAll) root.querySelectorAll('input[type="date"]').forEach(enhance); };
  const css = `.dmy{position:relative;display:block;min-width:0;max-width:100%}
.toolbar .dmy,.tgrp .dmy,label.hint .dmy,.mc-when .dmy,p .dmy{display:inline-block;vertical-align:middle}
.bar .dmy{flex:1;min-width:0}
html .dmy>input.dmy-t{width:100%;box-sizing:border-box;padding-right:38px!important;font-variant-numeric:tabular-nums}
.toolbar .dmy>input.dmy-t,.tgrp .dmy>input.dmy-t,label.hint .dmy>input.dmy-t,.mc-when .dmy>input.dmy-t{width:calc(10ch + 58px)}
html .dmy>input.dmy-n{position:absolute!important;inset:0 0 0 auto!important;width:40px!important;height:auto!important;min-width:0!important;max-width:none!important;padding:0!important;margin:0!important;border:0!important;opacity:0!important;cursor:pointer;box-shadow:none!important;background:none!important;outline:none!important}
.dmy-i{position:absolute;right:12px;top:50%;width:16px;height:16px;margin-top:-8px;pointer-events:none;background:currentColor;opacity:.62;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='5' width='17' height='15.5' rx='2'/%3E%3Cpath d='M3.5 10h17M8 3v4M16 3v4'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='5' width='17' height='15.5' rx='2'/%3E%3Cpath d='M3.5 10h17M8 3v4M16 3v4'/%3E%3C/svg%3E") center/contain no-repeat}
.dmy:has(input.dmy-n:focus-visible) .dmy-i{opacity:1}`;
  function start() {
    if (!document.getElementById("dmyCss")) document.head.append(Object.assign(document.createElement("style"), {id: "dmyCss", textContent: css}));
    scan(document.body);
    new MutationObserver(list => list.forEach(r => r.addedNodes.forEach(x => { if (x.nodeType === 1) scan(x); }))).observe(document.body, {childList: true, subtree: true});
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  root.MMDates = {parse, toDmy};
})();

/* ------------------------------------------------------------------ Display: page width and size, the same in both apps
 * Width = how wide the page is on the screen (px, or "full"). Size = text, rows and buttons together (percent).
 * Kept on this device only. The CSS reads --page-w and --ui-z (themes_build.py). */
(function () {
  const R = document.documentElement, MIN_W = 1100, DEF_W = 1800, SIZES = [80, 90, 100, 110, 120, 130], PRE = [[1100, "Narrow"], [1400, "Medium"], [1800, "Wide"]];
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, put = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* this visit only */ } };
  let w = get("mm_width"), z = +get("mm_size");
  w = w === "full" ? w : +w >= MIN_W ? +w : DEF_W; if (!SIZES.includes(z)) z = 100;
  const laptop = () => !!document.querySelector(".topnav");
  /** The least room a page needs at 100%: sizes that would leave less are not offered. */
  const need = () => laptop() ? innerWidth >= 1180 ? 1040 : innerWidth >= 760 ? 760 : 340 : innerWidth >= 960 ? 900 : 340;
  const top = () => SIZES.filter(s => s <= 100 || innerWidth * 100 / s >= need()).pop();
  const size = () => Math.min(z, top()) / 100;
  /** Where the page starts, and how much room it has. 0 = no side bar: the page simply fills the window. */
  const left = () => (laptop() ? innerWidth >= 1180 && 256 : innerWidth >= 960 && 248) * size();
  const room = () => left() ? R.clientWidth - left() : 0;
  const width = () => w === "full" || w >= room() ? room() : w;
  let edge;
  function update() {
    const max = Math.round(room()), now = Math.round(width()), wide = max > MIN_W + 60, full = now >= max, s = Math.round(size() * 100);
    document.querySelectorAll(".dsp").forEach(d => {
      const q = x => d.querySelector(x), rg = q("input");
      q(".dsp-w").classList.toggle("hidden", !wide); q(".dsp-n").classList.toggle("hidden", wide || !left());
      rg.max = max; rg.value = now; rg.setAttribute("aria-valuetext", full ? "Full width" : `${now} pixels`);
      q(".dsp-wo").textContent = full ? "Full width" : `${now} px`; q(".dsp-so").textContent = s + "%";
      d.querySelectorAll("[data-w]").forEach(b => { const v = b.dataset.w; b.classList.toggle("hidden", v !== "full" && +v >= max); const on = v === "full" ? full : !full && now === +v; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      q('[data-s="-1"]').disabled = s <= SIZES[0]; q('[data-s="1"]').disabled = s >= top();
    });
    if (edge) { edge.classList.toggle("hidden", !wide); edge.style.left = `${(left() + now - 12) / size()}px`; }
  }
  function apply() {
    R.style.setProperty("--page-w", w === "full" ? "99999px" : w + "px"); R.style.setProperty("--ui-z", size());
    R.toggleAttribute("data-short", innerHeight / size() < 600);
    update(); refitAll();
  }
  const setW = v => { const m = room(); w = v === "full" || v >= m - 8 ? "full" : Math.max(MIN_W, Math.round(v / 10) * 10); put("mm_width", w); apply(); };
  const setZ = d => { const i = SIZES.indexOf(Math.round(size() * 100)) + d; if (SIZES[i] && SIZES[i] <= top()) { z = SIZES[i]; put("mm_size", z); apply(); } };
  const reset = () => { w = DEF_W; z = 100; put("mm_width", null); put("mm_size", null); apply(); };
  /** The controls. `cls`: the app's own small-button class. */
  const html = (cls = "sm") => { setTimeout(update); return `<div class="dsp">
    <div class="dsp-w"><div class="dsp-h"><b>Page width</b><span class="dsp-wo"></span></div>
      <input type="range" min="${MIN_W}" max="4000" step="10" aria-label="Page width">
      <div class="dsp-q">${PRE.concat([["full", "Full"]]).map(([v, l]) => `<button type="button" class="${cls}" data-w="${v}">${l}</button>`).join("")}</div></div>
    <p class="hint dsp-n hidden">This window is narrow, so the page already fills it.</p>
    <div class="dsp-h dsp-sr"><b>Size</b><span class="dsp-st"><button type="button" class="${cls}" data-s="-1" aria-label="Smaller">−</button><span class="dsp-so" aria-live="polite"></span><button type="button" class="${cls}" data-s="1" aria-label="Larger">+</button></span></div>
    <div class="dsp-h dsp-f"><span class="hint">Same on every page. Kept on this device.</span><button type="button" class="${cls}" data-dspreset="1">Reset</button></div></div>`; };
  function start() {
    document.addEventListener("input", e => { if (e.target.closest?.(".dsp")) setW(+e.target.value); });
    document.addEventListener("click", e => { const b = e.target.closest?.(".dsp button"); if (!b) return;
      if (b.dataset.w) setW(b.dataset.w === "full" ? "full" : +b.dataset.w); else if (b.dataset.s) setZ(+b.dataset.s); else reset(); });
    // the "Display" button and its panel
    const btn = document.getElementById("dspBtn"), pop = document.getElementById("dspPop");
    if (btn && pop) {
      const show = on => { pop.classList.toggle("hidden", !on); btn.setAttribute("aria-expanded", on); if (on) { pop.innerHTML = `<div class="dsp-t">Display</div>${html(laptop() ? "sm" : "btn sm")}`; update(); document.getElementById("thmPop")?.classList.add("hidden"); document.getElementById("thmBtn")?.setAttribute("aria-expanded", false); } };
      document.getElementById("thmBtn")?.addEventListener("click", () => setTimeout(() => { const m = document.getElementById("thmPop"); if (!m || m.classList.contains("hidden")) return;
        m.style.translate = ""; const r = m.getBoundingClientRect(), by = Math.max(12 - r.left, Math.min(0, R.clientWidth - 12 - r.right)); if (by) m.style.translate = `${by / size()}px`;  // stay inside a small window
        m.scrollIntoView({block: "nearest"}); }));
      btn.addEventListener("click", () => show(pop.classList.contains("hidden")));
      document.addEventListener("click", e => { if (!pop.contains(e.target) && !btn.contains(e.target)) show(false); }, true);
      document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.classList.contains("hidden")) { show(false); btn.focus(); } });
    }
    // the page's right edge: drag it; double-click for full width
    edge = document.createElement("div"); edge.id = "dspEdge"; edge.className = "hidden"; edge.title = "Drag to change the page width. Double-click for full width.";
    (document.querySelector(".wrap") || document.body).append(edge);
    edge.addEventListener("pointerdown", e => { e.preventDefault(); edge.setPointerCapture(e.pointerId); edge.classList.add("drag"); const off = left() + width() - e.clientX;
      const move = m => setW(m.clientX + off - left()), end = () => { edge.classList.remove("drag"); edge.removeEventListener("pointermove", move); };
      edge.addEventListener("pointermove", move); edge.addEventListener("pointerup", end, {once: true}); edge.addEventListener("pointercancel", end, {once: true}); });
    edge.addEventListener("dblclick", () => setW("full"));
    addEventListener("resize", apply); apply();
  }
  root.MMDisplay = {html, size, setW, setZ, reset};

  /** Charts are drawn for the width they have, so their height and letters stay the same size: draw again when the width changes. */
  const charts = new Set(), refit = el => { const n = el.clientWidth; if (!n || Math.abs(n - el._w) < 2) return; el._w = n; el._draw(); };
  const ro = root.ResizeObserver && new ResizeObserver(list => list.forEach(e => refit(e.target)));
  function refitAll() { charts.forEach(el => { if (el.isConnected) refit(el); else { charts.delete(el); ro?.unobserve(el); } }); }
  root.MMFit = (el, draw) => { el._draw = draw; el._w = el.clientWidth; charts.add(el); ro?.observe(el); };
  addEventListener("hashchange", () => setTimeout(refitAll));
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();

root.MMConnect = function (ui) {
const {esc, inr, pct, d8, field, inp, sel, dl, tagsOf, uniq} = ui;
if (!document.getElementById("mcCss")) document.head.append(Object.assign(document.createElement("style"), {id: "mcCss", textContent: CSS}));

// ------------------------------------------------------------------ small pieces
const btn = (value, label, cls = "", attrs = "formnovalidate") => `<button value="${value}" class="${ui.btn} ${cls}" ${attrs}>${label}</button>`;
const title = t => `<${ui.h}>${t}</${ui.h}>`;
const sums = list => `<div class="${ui.sum}">${list.filter(Boolean).map(([l, v, cls]) => `<div><small>${l}</small><b class="${cls || ""}">${v}</b></div>`).join("")}</div>`;
const foot = html => `<div class="err" role="alert"></div><div class="${ui.foot}">${html}</div>`;
const signed = (v, dp = 0) => `<span class="${v > 0.004 ? "mc-pos" : v < -0.004 ? "mc-neg" : ""}">${v > 0.004 ? "+" : v < -0.004 ? "−" : ""}${inr(Math.abs(v), dp)}</span>`;
const minus = v => v < -0.5 ? `<span class="mc-neg">−${inr(-v)}</span>` : inr(v);  // for tables: the sign only when it is a loss
const tagHtml = s => tagsOf(s).map(t => `<span class="tag sm">${esc(t)}</span>`).join(" ");
const at = day => !day || day === ui.today() ? "today" : `on ${d8(day)}`;  // the date the figures are worked out for
const tap = attrs => `class="mc-row mc-tap" role="button" tabindex="0" ${attrs}`;
const bankOf = x => x.institution || x.inv_name || x.name;
const fdName = x => esc(x.inv_name || x.name), fdNo = x => (x.fd_number_now || x.fd_number) ? `no. ${x.fd_number_now || x.fd_number}` : "";
const clean = v => String(v ?? "").replace(/[,₹\s]/g, "");
/** Click and Enter/Space on everything with this data attribute. */
function wire(el, attr, fn) {
  el.querySelectorAll(`[data-${attr}]`).forEach(x => {
    x.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); Promise.resolve(fn(x.getAttribute("data-" + attr), x)).catch(ex => ui.toast(ex.message, 5000)); });
    if (x.tagName !== "BUTTON") x.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); x.click(); } });
  });
}
const about = (inv, live) => ({table: "investments", id: inv.id, label: inv.name || inv.kind, live});
async function find(list, id, gone) {
  const c = await ui.load(), x = c[list].find(r => r.id === id);
  if (!x) { ui.close(); ui.toast(gone); }
  return [c, x];
}

// ------------------------------------------------------------------ one investment
async function invDetail(id) {
  const [c, i] = await find("investments", id, "That investment is no longer here");
  if (!i) return;
  const takes = c.takings.filter(t => t.inv_id === id), closed = i.status === "closed";
  const badge = closed ? `<span class="badge grey">Closed</span>` : i.matured ? `<span class="badge amber">Matured</span>` : `<span class="badge green">Active</span>`;
  const ends = !i.matures_on ? null : i.auto_renew === "yes" ? "Renews" : "Matures";
  ui.open(`${title(`${esc(i.name)}${i.private ? " 🔒" : ""} ${badge}`)}
    <div class="hint">${[i.fd_number_now && `Number <b>${esc(i.fd_number_now)}</b>`, esc(i.institution), esc(i.holder), `<b>${esc(ui.moneyOf(i))}</b>`].filter(Boolean).join(" · ")}<br>
      ${pct(i.rate_now)} a year, ${i.payout === "payout" ? "interest paid out to you" : METHOD_WORD[i.compounding] || ""} · started ${d8(i.start_date)} with ${inr(i.principal)}${closed && i.closed_date ? ` · closed ${d8(i.closed_date)}` : ""} ${tagHtml(i.tags)}</div>
    ${ui.meta(i)}
    ${i.ask_renewed ? `<div class="mc-ask"><b>This matured on ${d8(i.matures_on)}. Did the bank renew it?</b>
      <div class="mc-sub">“Renewed” adds the interest and starts it again for the same length, every time it matures.</div>
      <div class="b">${btn("renew_yes", "Yes, it was renewed", "primary")}${btn("renew_no", "No, it stopped")}</div></div>` : ""}
    ${sums([[closed ? "Received" : `Value ${at(c.asof)}`, inr(i.value_today, 2)], ["Interest earned", inr(i.interest_earned, 2), "mc-pos"],
      !closed && i.matures_on && [`${ends} ${d8(i.matures_on)}`, inr(i.maturity_value, 2)],
      i.owed && ["Owed to the bank", inr(i.owed, 2), "mc-neg"], i.owed && !closed && ["Left for you", inr(i.value_today - i.owed, 2)]])}
    ${i.notes ? `<p class="hint">${esc(i.notes)}</p>` : ""}
    <div class="mc-h"><span>LD/AD loans on this FD</span>${takes.length ? `<span class="r">${inr(takes.reduce((a, t) => a + t.amount, 0))}</span>` : ""}</div>
    ${takes.length ? `<div class="mc-list">${takes.map(takeRow).join("")}</div>` : `<p class="hint">None. Use “Take LD/AD Loan” when you borrow against this deposit.</p>`}
    ${i.renewal_list.length ? `<div class="mc-h"><span>Renewals</span><span class="r">${i.renewal_list.length}</span></div><div class="mc-list">${[...i.renewal_list].reverse().map(r =>
      `<div ${tap(`data-ren="${r.n}" aria-label="Correct the renewal of ${d8(r.date)}"`)}><div class="m"><b>${d8(r.date)}</b>${r.fixed ? ` <span class="badge blue">corrected</span>` : ""}
        <div class="mc-sub">until ${d8(r.until)} at ${pct(r.rate)}${r.fd_number ? ` · no. ${esc(r.fd_number)}` : ""}</div></div><div class="n"><b>${inr(r.amount, 2)}</b><div class="mc-sub">change</div></div></div>`).join("")}</div>` : ""}
    ${foot(`${closed ? btn("reopen", "Reopen", "alt") : btn("close", "Close investment", "end")}${btn("edit", "Edit")}${ui.familyOn() ? btn("history", "History") : ""}${btn("cancel", "Done")}${closed ? "" : btn("take", "Take LD/AD Loan", "primary grow")}`)}`,
    async (fd, act) => {
      if (act === "edit") return ui.editInv(i);
      if (act === "close") return closeInvForm(i);
      if (act === "reopen") { await ui.api.reopenInv(i.id); ui.toast(i.taken_count ? "Reopened. LD/AD loan payments recorded when it closed are kept; open a loan to change them." : "Reopened"); return invDetail(id); }
      if (act === "history") return ui.history(i.id, `History: ${i.name}`, () => invDetail(id));
      if (act === "take") return takeForm(i);
      if (act === "renew_yes" || act === "renew_no") { await ui.api.renew(i.id, act === "renew_yes"); ui.toast("Saved"); return invDetail(id); }
    },
    f => { wire(f, "take", takeDetail); wire(f, "ren", n => renewForm(i, i.renewal_list.find(r => String(r.n) === n))); },
    about(i, () => invDetail(id)));
}
const takeRow = t => `<div ${tap(`data-take="${esc(t.id)}"`)}><div class="m"><b>${inr(t.amount)}</b> on ${d8(t.date)} ${t.settled ? `<span class="badge grey">Paid back</span>` : ""}
    <div class="mc-sub">${pct(t.rate)} a year, ${METHOD_WORD[t.compounding] || "compounded yearly"}${t.linked ? ` · ${inr(t.linked)} lent out` : ""}${t.note ? ` · ${esc(t.note)}` : ""}</div></div>
    <div class="n">${t.settled ? `<b>${inr(t.paid)}</b><div class="mc-sub">paid in all</div>` : `<b>${inr(t.total_due)}</b><div class="mc-sub">to pay back</div>`}</div></div>`;

/** Close (withdraw) a deposit: the day and what the bank paid; LD/AD loans still owed can be paid back from it. */
function closeInvForm(i) {
  const day = i.matured && i.matures_on && i.matures_on <= ui.today() ? i.matures_on : ui.today();
  ui.open(`${title(`Close ${esc(i.name)}`)}
    <p class="hint">Worth <b>${inr(i.value_today, 2)}</b> today${i.owed ? `, and <b>${inr(i.owed, 2)}</b> is owed to the bank on LD/AD loans` : ""}. Interest stops on the day it closes. Leave the amount empty to use the app's figure.</p>
    <div class="${ui.grid}">
      ${field("Closed on", inp("closed_date", day, `type="date" required min="${esc(i.start_date)}" max="${ui.today()}"`))}
      ${field("Amount received (₹)", inp("closed_amount", "", `inputmode="decimal" autocomplete="off" placeholder="optional"`))}
      ${i.taken_open ? `<label class="check full"><input type="checkbox" name="pay_back" value="1" checked><span>The bank kept the LD/AD loan from this money: mark ${i.taken_open === 1 ? "it" : `all ${i.taken_open}`} paid back on that day</span></label>` : ""}
    </div>${foot(`${btn("back", "Back")}${btn("save", "Close investment", "danger grow", "")}`)}`,
    async (fd, act) => {
      if (act === "save") { await ui.api.closeInv(Object.assign(fd, {id: i.id, closed_amount: clean(fd.closed_amount), pay_back: fd.pay_back ? 1 : 0})); ui.toast("Investment closed"); }
      return invDetail(i.id);
    }, null, about(i));
}
function renewForm(i, r) {
  let fix = {}; try { fix = (JSON.parse(i.renewals || "{}") || {})[r.n] || {}; } catch (e) { /* unreadable: show the calculated figures */ }
  ui.open(`${title(`Renewal of ${d8(r.date)}`)}
    <p class="hint">The app worked out <b>${inr(r.before, 2)}</b>. Type what the bank really used; leave a box empty to keep the app's figure. Later renewals follow from this one.</p>
    <div class="${ui.grid}">
      ${field("Amount renewed (₹)", inp("amount", fix.amount ?? "", `inputmode="decimal" placeholder="${r.before.toFixed(2)}"`), "full")}
      ${field("If that differs, it is because of", sel("moved", [["0", "Tax or the bank's own figure"], ["1", "Money I took out or added"]], fix.moved ? "1" : "0"), "full")}
      ${field("Interest rate (% a year)", inp("rate", fix.rate ?? "", `inputmode="decimal" placeholder="${esc(r.rate)}"`))}
      ${field("New FD number", inp("fd_number", fix.fd_number ?? "", `maxlength="60" autocomplete="off" placeholder="${esc(r.fd_number || "same as before")}"`))}
    </div>${foot(`${btn("back", "Back")}${btn("save", "Save", "primary grow", "")}`)}`,
    async (fd, act) => {
      if (act === "save") { await ui.api.renewal(Object.assign(fd, {id: i.id, n: r.n})); ui.toast("Saved"); }
      return invDetail(i.id);
    }, null, about(i));
}

// ------------------------------------------------------------------ taking money
/** Rough interest for a hint while typing (the real figure counts exact days). */
const roughly = (p, rate, method, days) => { const n = PER_YEAR[method] ?? 1, r = rate / 100, t = days / 365, whole = n ? Math.floor(n * t + .01) : 0;
  return p * ((n ? Math.pow(1 + r / n, whole) : 1) * (1 + r * Math.max(0, t - (n ? whole / n : 0))) - 1); };
/** On the investment form: the bank's rate and compounding for money taken. They show what the money already taken has
 *  now; changing them works that out again too. Different values stay as they are until one is chosen for all. */
function takeNow(i) {
  const r = (i && i.taken_rates) || [], c = (i && i.taken_types) || [];
  return {rate: r.length > 1 ? "" : r.length ? r[0] : (i && (i.take_rate ?? i.take_rate_now)) ?? 14, type: c.length > 1 ? "" : c.length ? c[0] : (i && i.take_compounding) || "yearly", rates: r, types: c, n: (i && i.taken_count) || 0};
}
function takeFields(i) {
  const now = takeNow(i);
  return `${field(now.n ? "Bank's interest on LD/AD loans (%)" : "LD/AD loan: bank's interest (%)", inp("take_rate", now.rate, `inputmode="decimal"${now.rates.length > 1 ? ` placeholder="now ${esc(now.rates.join(" and "))}"` : ""}`))}
      ${field(now.n ? "Compounding of LD/AD loans" : "Its compounding", sel("take_compounding", now.types.length > 1 ? [["", "Keep each"], ...METHODS] : METHODS, now.type))}
      <div class="full hint" data-takenote aria-live="polite" hidden></div>`;
}
/** What to save from those two boxes: only what was filled in, and which of them also apply to money already taken. */
function takeData(i, fd) {
  const now = takeNow(i), out = {}, apply = [], rate = clean(fd.take_rate);
  if (rate !== "") { out.take_rate = rate; if (now.n && +rate !== now.rate) apply.push("rate"); }
  if (fd.take_compounding) { out.take_compounding = fd.take_compounding; if (now.n && fd.take_compounding !== now.type) apply.push("compounding"); }
  return Object.assign(out, {take_apply: apply});
}
function takeNote(i, f) {
  const el = f.querySelector("[data-takenote]"), n = takeNow(i).n, on = takeData(i, {take_rate: f.elements.take_rate.value, take_compounding: f.elements.take_compounding.value}).take_apply.length > 0;
  el.hidden = !on; if (on) el.innerHTML = `<b>Saving also recalculates ${n === 1 ? "the LD/AD loan" : `the ${n} LD/AD loans`} on this investment</b>, from the day ${n === 1 ? "it was" : "each was"} taken.${n === 1 ? "" : " To change just one, open it and use Edit there."}`;
}
function takeForm(i, t = null) {
  const v = Object.assign({date: ui.today(), rate: i.take_rate_now, compounding: i.take_compounding_now}, t || {});
  ui.open(`${title(t ? "Edit LD/AD loan" : `Take LD/AD loan on ${esc(i.name)}`)}
    <p class="hint">It is worth <b>${inr(i.value_today, 2)}</b> today${i.owed ? `, and <b>${inr(i.owed, 2)}</b> is owed to the bank` : ""}. The deposit keeps earning its own interest.</p>
    <div class="${ui.grid}">
      ${field("Amount taken (₹)", inp("amount", v.amount, 'required inputmode="decimal" autocomplete="off"'))}
      ${field("Date", inp("date", v.date, `type="date" required min="${esc(i.start_date)}" max="${ui.today()}"`))}
      ${field("Bank's interest (% a year)", inp("rate", v.rate, 'required inputmode="decimal"'))}
      ${field("Compounding", sel("compounding", METHODS, v.compounding))}
      ${field("Expected return date (optional)", inp("due_date", v.due_date, 'type="date"'))}
      ${field("Tags (optional)", inp("tags", v.tags, 'placeholder="shop, family" autocomplete="off"'))}
      ${field("Note (optional)", inp("note", v.note, 'placeholder="what it is for" autocomplete="off"'), "full")}
      <div class="full hint" data-out aria-live="polite"></div>
    </div>${foot(`${btn("back", "Back")}${btn("save", t ? "Save" : "Take LD/AD Loan", "primary grow", "")}`)}`,
    async (fd, act) => {
      if (act === "back") return t ? takeDetail(t.id) : invDetail(i.id);
      const r = await ui.api.taking(Object.assign(fd, {id: t?.id, inv_id: i.id}));
      ui.toast(t ? "Saved" : "LD/AD loan saved"); return takeDetail(r);
    },
    f => { const upd = () => { const g = n => f.elements[n].value, p = +clean(g("amount")) || 0, r = +g("rate") || 0, m = g("compounding");
      f.querySelector("[data-out]").innerHTML = p ? `Bank's interest: about <b>${inr(roughly(p, r, m, 30.4))}</b> after a month, <b>${inr(roughly(p, r, m, 365))}</b> after a year.` : ""; };
      f.oninput = upd; upd(); }, about(i));
}
async function takeDetail(id) {
  const [c, t] = await find("takings", id, "That entry is no longer here");
  if (!t) return;
  const i = c.investments.find(x => x.id === t.inv_id), links = c.links.filter(k => k.taking_id === id);
  ui.open(`${title(`LD/AD loan ${inr(t.amount)} on ${esc(t.inv_name)} ${t.settled ? `<span class="badge grey">Paid back</span>` : `<span class="badge amber">To pay back</span>`}`)}
    <div class="hint">Taken ${d8(t.date)} at ${pct(t.rate)} a year, ${METHOD_WORD[t.compounding] || ""}${t.due_date ? ` · you expected to return it by ${d8(t.due_date)}` : ""}${t.note ? `<br>${esc(t.note)}` : ""} ${tagHtml(t.tags)}</div>
    ${ui.meta(t)}
    ${sums([t.settled ? ["Paid back in all", inr(t.paid, 2)] : [`To pay back ${at(c.asof)}`, inr(t.total_due, 2), "mc-neg"], ["Bank's interest", inr(t.interest_accrued, 2)],
      !t.settled && t.repaid && ["Still out", inr(t.outstanding, 2)],
      [`Deposit earned on it`, inr(t.fd_earned, 2), "mc-pos"], [t.net_cost >= 0 ? "Real cost to you" : "Gain after the bank", inr(Math.abs(t.net_cost), 2)], t.carried && ["Unpaid interest added", inr(t.carried, 2)]])}
    <p class="hint">Over ${t.days} day${t.days === 1 ? "" : "s"}. Real cost = the bank's interest minus what the same money earned in the deposit.${EVERY[t.compounding] ? ` Interest not paid is added every ${EVERY[t.compounding]}, counted from the day it was taken, and then costs interest too.` : ""}</p>
    ${t.settled ? "" : `<label class="mc-when"><span>If you pay back on</span><input type="date" data-when value="${esc(c.asof)}" min="${esc(t.date)}"><b data-owed aria-live="polite">${inr(t.total_due, 2)}</b></label>`}
    <div class="mc-h"><span>Lent to</span>${t.linked ? `<span class="r">${inr(t.linked)}</span>` : ""}</div>
    ${links.length ? `<div class="mc-list">${links.map(k => linkRow(k, "loan")).join("")}</div>` : ""}
    ${t.unlinked > 0.5 ? `<p class="hint">${links.length ? `${inr(t.unlinked)} is not linked to any loan.` : "Not linked. If you lent this money to someone, link it to see your profit."}</p>` : ""}
    ${t.unlinked > 0.5 ? btn("link", "Link to lending", "sm") : ""}
    ${t.paybacks.length ? `<div class="mc-h"><span>Paid back</span><span class="r">${inr(t.paid, 2)}</span></div><div class="mc-list">${t.paybacks.map(p => `<div class="mc-row"><div class="m"><b>${inr(p.amount, 2)}</b> on ${d8(p.date)}
      <div class="mc-sub">${inr(p.to_interest, 2)} interest + ${inr(p.to_principal, 2)} of the money${p.note ? ` · ${esc(p.note)}` : ""}</div></div>
      <button type="button" class="${ui.btn} sm" data-editback="${esc(p.id)}" aria-label="Edit this payment">Edit</button></div>`).join("")}</div>` : ""}
    ${foot(`${btn("delete", "Delete", "danger")}${btn("edit", "Edit")}${btn("back", "Back")}${t.settled ? "" : btn("pay", "Pay back", "primary grow")}`)}`,
    async (fd, act) => {
      if (act === "back") return invDetail(t.inv_id);
      if (act === "edit") return takeForm(i, t);
      if (act === "pay") return payForm(i, t);
      if (act === "link") return linkForm({t});
      if (act === "delete") {
        if (!confirm(`Delete this ${inr(t.amount)} taken on ${d8(t.date)}${t.paybacks.length || links.length ? ", with its payments and links" : ""}?`)) return;
        await ui.api.del("takings", t.id); ui.toast("Deleted"); return invDetail(t.inv_id);
      }
    },
    f => {
      const when = f.querySelector("[data-when]"), out = f.querySelector("[data-owed]");
      if (when) when.onchange = async () => { if (!when.value) return;
        const day = when.value, x = (await ui.load(day)).takings.find(r => r.id === id); if (when.value === day) out.textContent = x ? inr(x.total_due, 2) : "not taken yet"; };
      wireLinks(f, links, () => takeDetail(id));
      wire(f, "editback", pid => payForm(i, t, t.paybacks.find(p => p.id === pid)));
    }, about(i, () => takeDetail(id)));
}
function payForm(i, t, p = null) {
  let typed = !!p;
  ui.open(`${title(p ? "Edit payment to the bank" : "Pay back the bank")}
    <p class="hint">LD/AD loan of ${inr(t.amount)} on ${esc(t.inv_name)}, taken ${d8(t.date)}. Payments cover the interest first, then the loan.</p>
    <div class="${ui.grid}">
      ${field("Pay back", sel("mode", [["all", "Everything"], ["part", "Part of it"]], p ? p.mode : "all"))}
      ${field("Date", inp("date", p ? p.date : ui.today(), `type="date" required min="${esc(t.date)}" max="${ui.today()}"`))}
      ${field("Amount paid (₹)", inp("amount", (p ? p.amount : t.total_due).toFixed(2), 'required inputmode="decimal" autocomplete="off"'), "full")}
      ${field("Note (optional)", inp("note", p ? p.note : "", 'autocomplete="off"'), "full")}
      <div class="full hint" data-out aria-live="polite">${p ? "Saving works out what you owe the bank again." : ""}</div>
    </div>${foot(`${p ? btn("delete", "Delete", "danger") : ""}${btn("back", "Back")}${btn("save", p ? "Save" : "Save payment", "primary grow", "")}`)}`,
    async (fd, act) => {
      if (act === "delete") { if (!confirm("Delete this payment? What you owe is worked out again.")) return; await ui.api.del("paybacks", p.id); ui.toast("Deleted"); return takeDetail(t.id); }
      if (act === "save") { await ui.api.payback(Object.assign(fd, {id: p?.id, taking_id: t.id})); ui.toast(p ? "Saved" : "Payment saved"); }
      return takeDetail(t.id);
    },
    f => {
      const el = f.elements, out = f.querySelector("[data-out]");
      if (p) return;  // an edit keeps what was typed; the owed figure would count this payment itself
      const upd = async () => {
        const day = el.date.value; if (!day) return;
        const x = (await ui.load(day)).takings.find(r => r.id === t.id);
        if (!x || el.date.value !== day || !out.isConnected) return;
        const all = el.mode.value === "all";
        if (!typed) el.amount.value = all ? x.total_due.toFixed(2) : "";
        out.innerHTML = `Owed on ${d8(day)}: <b>${inr(x.total_due, 2)}</b> (${inr(x.outstanding, 2)} + ${inr(x.interest_due, 2)} interest).${all ? " If the bank took a different amount, type what it really took." : ""}`;
      };
      el.amount.oninput = () => { typed = true; };
      el.date.onchange = upd; el.mode.onchange = () => { typed = false; upd(); }; upd();
    }, about(i));
}

// ------------------------------------------------------------------ links between money taken and loans
/** One link. side "loan": shown inside money taken (names the borrower); side "fd": shown inside a loan (names the deposit). */
const linkRow = (k, side) => `<div class="mc-row"><div class="m mc-tap" role="button" tabindex="0" data-go="${esc(side === "loan" ? k.loan_id : k.taking_id)}">
    <b>${side === "loan" ? esc(k.borrower) : fdName(k)}</b>${side === "loan" && k.loan_status === "closed" ? ` <span class="badge grey">Closed</span>` : ""}
    <div class="mc-sub">${inr(k.amount)} ${side === "loan" ? `lent at ${pct(k.loan_rate)} a year` : `taken at ${pct(k.rate)} a year${fdNo(k) ? ` · ${esc(fdNo(k))}` : ""}`} · earns ${inr(k.lend_interest)}, bank takes ${inr(k.bank_interest)}</div></div>
    <div class="n"><b>${signed(k.profit)}</b><div class="mc-sub">profit so far</div></div>
    <button type="button" class="${ui.btn} sm" data-relink="${esc(k.id)}" aria-label="Change the linked amount">Edit</button></div>`;
function wireLinks(f, links, back, go = ui.openLoan) {
  wire(f, "go", go);
  wire(f, "relink", id => linkForm({link: links.find(k => k.id === id), back}));
}
async function linkForm({t = null, loan = null, link = null, back = null}) {
  const c = await ui.load();
  if (link) { t = c.takings.find(x => x.id === link.taking_id); loan = c.loans.find(x => x.id === link.loan_id); }
  back = back || (() => t ? takeDetail(t.id) : ui.openLoan(loan.id));
  const joined = (a, b) => c.links.some(k => k.taking_id === a && k.loan_id === b), left = x => x.lent - x.linked;
  const rowsT = link ? [t] : t ? [t] : c.takings.filter(x => x.unlinked > 0.5 && !joined(x.id, loan.id)).sort((a, b) => a.settled - b.settled);
  const rowsL = link ? [loan] : loan ? [c.loans.find(x => x.id === loan.id)] : c.loans.filter(x => left(x) > 0.5 && !joined(t.id, x.id)).sort((a, b) => (a.status === "closed") - (b.status === "closed"));
  const most = (a, b) => a && b ? Math.max(0, Math.min(link ? a.unlinked + link.amount : a.unlinked, link ? left(b) + link.amount : left(b))) : 0;
  const inv = t && c.investments.find(x => x.id === t.inv_id);
  ui.open(`${title(link ? "Change this link" : "Link an LD/AD loan to lending")}
    <p class="hint">Say how much of an LD/AD loan went into a loan you gave. One loan can use several LD/AD loans, and one LD/AD loan can go to several people.</p>
    <div class="${ui.grid}">
      ${field("LD/AD loan", sel("taking_id", rowsT.map(x => [x.id, `${x.fd_number || x.inv_name}, ${inr(x.amount)}, ${d8(x.date)}`]), t?.id), "full")}
      ${rowsL.length ? field("Lent to", sel("loan_id", rowsL.map(x => [x.id, `${x.borrower}, ${inr(x.lent)}, ${d8(x.start_date)}${x.status === "closed" ? " (closed)" : ""}`]), loan?.id), "full") : `<p class="full hint">There is no loan left to link. Lend the money first.</p>`}
      ${rowsL.length ? field("Amount that went into it (₹)", inp("amount", link ? link.amount : "", 'required inputmode="decimal" autocomplete="off"'), "full") : ""}
      <div class="full hint" data-out aria-live="polite"></div>
    </div>${foot(`${link ? btn("unlink", "Remove link", "danger") : ""}${btn("back", "Back")}${t && !link ? btn("new", "Lend to someone new") : ""}${rowsL.length && rowsT.length ? btn("save", "Save", "primary grow", "") : ""}`)}`,
    async (fd, act) => {
      if (act === "new") return ui.newLoan({principal: t.unlinked, start_date: t.date}, async id => { await ui.api.link({taking_id: t.id, loan_id: id, amount: Math.min(t.unlinked, (await ui.load()).loans.find(x => x.id === id)?.lent || 0)});
        ui.toast("Lent and linked"); return takeDetail(t.id); });
      if (act === "unlink") { if (!confirm("Remove this link? The loan and the money taken stay as they are.")) return; await ui.api.del("links", link.id); ui.toast("Link removed"); }
      if (act === "save") { await ui.api.link({id: link?.id, taking_id: fd.taking_id, loan_id: fd.loan_id, amount: clean(fd.amount)}); ui.toast("Linked"); }
      return back();
    },
    f => {
      const el = f.elements; let typed = !!link;
      const upd = () => {
        if (!el.loan_id || !el.taking_id.value) { if (!rowsT.length) f.querySelector("[data-out]").textContent = "All money taken is already linked."; return; }
        const from = rowsT.find(x => x.id === el.taking_id.value), to = rowsL.find(x => x.id === el.loan_id.value), m = most(from, to);
        if (!typed) el.amount.value = m ? String(Math.round(m * 100) / 100) : "";
        f.querySelector("[data-out]").textContent = `You can link up to ${inr(m, m % 1 ? 2 : 0)}.${from && to && to.start_date < from.date ? " This loan began before the money was taken; the interest from those days counts as your profit too." : ""}`;
      };
      if (el.amount) el.amount.oninput = () => { typed = true; };
      el.taking_id.onchange = upd; if (el.loan_id) el.loan_id.onchange = () => { if (!link) typed = false; upd(); }; upd();
    }, loan && !t ? {table: "loans", id: loan.id, label: `Loan to ${loan.borrower}`} : inv ? about(inv) : null);
}
/** The part of a loan's window about money taken from deposits. Nothing when there is nothing to link. */
function loanPart(det) {
  const l = det.loan, links = det.links || [];
  if (!links.length && !(det.can_link && l.lent - l.linked > 0.5)) return "";
  return `<div class="mc-h"><span>Money from your investments</span>${links.length ? `<span class="r">${inr(l.linked)}</span>` : ""}</div>
    ${links.length ? `<div class="mc-list">${links.map(k => linkRow(k, "fd")).join("")}</div>
      ${sums([["Interest from this loan", inr(l.interest_accrued, 2)], ["Bank's interest", inr(l.bank_interest, 2)], ["Your profit so far", signed(l.profit, 2)], ["Profit received", signed(l.profit_received, 2)]])}
      <p class="hint">Profit received = interest the borrower has paid minus interest you have paid the bank.</p>` : `<p class="hint">If this money came from an LD/AD loan on one of your deposits, link it to see your profit.</p>`}
    ${det.can_link && l.lent - l.linked > 0.5 ? `<button type="button" class="${ui.btn} sm" data-addlink="1">Link an LD/AD loan</button>` : ""}`;
}
function wireLoanPart(f, det, back) {
  wireLinks(f, det.links || [], back, takeDetail);
  wire(f, "addlink", () => linkForm({loan: det.loan, back}));
}

// ================================================================== SUMMARY PAGE
const st = {owner: "", bank: "", borrower: "", tag: "", period: "12m", mode: "earned", all: false, who: "people", whoAll: false};
/** What the chosen filters keep. Each one also keeps what is connected to a match (a bank's deposits, the money taken
 *  from them and the loans it went into), so a chain is never cut in half. Person means exactly that person's entries. */
function filtered(d) {
  const ids = a => new Set(a.map(x => x.id)), T = d.takings, L = d.loans, I = d.investments;
  let keepI = ids(I), keepT = ids(T), keepL = ids(L);
  const narrow = (i, t, l) => { const and = (a, b) => new Set([...a].filter(x => b.has(x))); keepI = and(keepI, i); keepT = and(keepT, t); keepL = and(keepL, l); };
  const toLoans = t => d.links.filter(k => t.has(k.taking_id)).map(k => k.loan_id), toTakes = l => d.links.filter(k => l.has(k.loan_id)).map(k => k.taking_id);
  if (st.owner) narrow(ids(I.filter(x => ui.ownerOf(x) === st.owner)), ids(T.filter(x => ui.ownerOf(x) === st.owner)), ids(L.filter(x => ui.ownerOf(x) === st.owner)));
  if (st.bank) { const i = ids(I.filter(x => bankOf(x) === st.bank)), t = ids(T.filter(x => i.has(x.inv_id))); narrow(i, t, new Set(toLoans(t))); }
  if (st.borrower) { const l = ids(L.filter(x => x.borrower === st.borrower)), t = new Set(toTakes(l)); narrow(new Set(T.filter(x => t.has(x.id)).map(x => x.inv_id)), t, l); }
  if (st.tag) {
    const has = x => tagsOf(x.tags).includes(st.tag), i = ids(I.filter(has)), l = ids(L.filter(has));
    const t = new Set([...T.filter(x => has(x) || i.has(x.inv_id)).map(x => x.id), ...toTakes(l)]);
    narrow(new Set([...i, ...T.filter(x => t.has(x.id)).map(x => x.inv_id)]), t, new Set([...l, ...toLoans(t)]));
  }
  return {asof: d.asof, investments: I.filter(x => keepI.has(x.id)), takings: T.filter(x => keepT.has(x.id)), loans: L.filter(x => keepL.has(x.id)),
    links: d.links.filter(k => keepT.has(k.taking_id) && keepL.has(k.loan_id))};
}
const total = (a, f) => a.reduce((s, x) => s + (typeof f === "string" ? x[f] : f(x)), 0);
function figures(v) {
  const inv = v.investments.filter(i => i.status !== "closed"), open = v.loans.filter(l => l.status !== "closed");
  const r = {inv: total(inv, "value_today"), lent: total(open, "outstanding"), due: total(open, l => Math.max(0, l.interest_due)), owed: total(v.takings, "total_due"), live: inv, open};
  r.net = r.inv + r.lent + r.due - r.owed;
  r.fdInt = total(inv, i => i.payout === "payout" ? 0 : i.interest_earned); r.fdPrin = r.inv - r.fdInt;  // interest inside the deposits / what was put in
  r.paidOut = total(inv, i => i.payout === "payout" ? i.interest_earned : 0);
  r.owedPrin = total(v.takings, "outstanding"); r.owedInt = r.owed - r.owedPrin;
  return r;
}
/** How much of each link is money still with the borrower AND still owed to the bank: {link id: amount}.
 *  Once the borrower returns principal, or the bank is paid back, that part no longer counts. */
function funding(d) {
  const by = a => Object.fromEntries(a.map(x => [x.id, x])), T = by(d.takings), L = by(d.loans), left = {}, out = {};
  d.links.forEach(k => {
    const t = T[k.taking_id], l = L[k.loan_id]; out[k.id] = 0;
    if (!t || !l || l.status === "closed" || t.settled || !l.lent || !t.amount) return;
    const a = left[l.id] ?? Math.max(0, l.outstanding), b = left[t.id] ?? Math.max(0, t.outstanding);
    const n = Math.max(0, Math.min(k.amount * l.outstanding / l.lent, k.amount * t.outstanding / t.amount, a, b));
    out[k.id] = n; left[l.id] = a - n; left[t.id] = b - n;
  });
  return out;
}
/** Where the principal with people came from, and where the money taken from deposits is. `v` is the filtered part of `d`. */
function sources(d, v, f) {
  const part = funding(d), T = new Set(v.takings.map(t => t.id)), L = new Set(v.loans.map(l => l.id)), r = {both: 0, otherFd: 0, otherPeople: 0, byLoan: {}};
  d.links.forEach(k => { const n = part[k.id], t = T.has(k.taking_id), l = L.has(k.loan_id);
    if (l) r.byLoan[k.loan_id] = (r.byLoan[k.loan_id] || 0) + n;
    if (t && l) r.both += n; else if (l) r.otherFd += n; else if (t) r.otherPeople += n; });
  return Object.assign(r, {fromFd: r.both + r.otherFd, own: Math.max(0, f.lent - r.both - r.otherFd), idle: Math.max(0, f.owedPrin - r.both - r.otherPeople)});
}
/** Ribbons from where money came (left) to where it is (right). Thickness = amount, on one scale. */
function sankey(el, left, right, flows) {
  root.MMFit(el, () => sankey(el, left, right, flows));
  left = left.filter(n => n.v >= .5); right = right.filter(n => n.v >= .5); flows = flows.filter(x => x[2] >= .5);
  const W = Math.max(230, Math.round(el.clientWidth || 340)), sum = total(left, "v") || 1, H0 = 170, bar = 10, gap = 16, uid = "sk" + (sankey.n = (sankey.n || 0) + 1);
  const tall = side => total(side, n => Math.max(40, n.v / sum * H0)) + gap * (side.length - 1), H = Math.max(tall(left), tall(right));
  const place = side => { let y = (H - tall(side)) / 2; side.forEach(n => { const slot = Math.max(40, n.v / sum * H0); n.h = Math.max(3, n.v / sum * H0); n.y = y + (slot - n.h) / 2; n.at = n.y; n.mid = y + slot / 2; y += slot + gap; }); };
  place(left); place(right);
  const L = Object.fromEntries(left.map(n => [n.k, n])), R = Object.fromEntries(right.map(n => [n.k, n])), x1 = bar, x2 = W - bar, m = W / 2;
  let defs = "", body = "";
  flows.forEach(([a, b, v], i) => { const s = L[a], t = R[b]; if (!s || !t) return; const h = Math.max(2, v / sum * H0), y = s.at, z = t.at; s.at += h; t.at += h;
    defs += `<linearGradient id="${uid}${i}"><stop offset="0" style="stop-color:${s.c}"/><stop offset="1" style="stop-color:${t.c}"/></linearGradient>`;
    body += `<path d="M${x1},${y}C${m},${y} ${m},${z} ${x2},${z}V${z + h}C${m},${z + h} ${m},${y + h} ${x1},${y + h}Z" fill="url(#${uid}${i})" opacity=".42"><title>${esc(s.l)} to ${esc(t.l)}: ${inr(v)}</title></path>`; });
  const node = (n, x, tx, anchor) => `<rect x="${x}" y="${n.y}" width="${bar}" height="${n.h}" rx="3" style="fill:${n.c}"/><text x="${tx}" y="${n.mid - 4}" text-anchor="${anchor}">${esc(n.l)}</text><text class="v" x="${tx}" y="${n.mid + 14}" text-anchor="${anchor}">${inr(n.v)}</text>`;
  body += left.map(n => node(n, 0, bar + 9, "start")).join("") + right.map(n => node(n, x2, x2 - 9, "end")).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${Math.ceil(H)}" role="img" aria-label="${esc(flows.filter(x => L[x[0]] && R[x[1]]).map(x => `${L[x[0]].l} to ${R[x[1]].l}: ${inr(x[2])}`).join("; "))}"><defs>${defs}</defs>${body}</svg>`;
}
const monthName = (k, long) => { if (k.length === 4) return k; const x = new Date(k + "-01T00:00:00");
  return long ? x.toLocaleDateString("en-IN", {month: "long", year: "numeric"}) : `${x.toLocaleDateString("en-IN", {month: "short"}).slice(0, 3)} ’${k.slice(2, 4)}`; };
/** Rows {k, fd, lend, bank, net} for the chosen period: months, or years for "All years". */
function earnings(v, period = st.period, mode = st.mode) {
  const got = mode === "got", rows = {}, add = (src, key) => Object.entries(src || {}).forEach(([m, x]) => { const k = period === "all" ? m.slice(0, 4) : m; (rows[k] = rows[k] || {k, fd: 0, lend: 0, bank: 0})[key] += x; });
  v.investments.forEach(i => add(got ? i.got_by_month : i.by_month, "fd"));
  v.loans.forEach(l => add(got ? l.interest_by_month : l.by_month, "lend"));
  v.takings.forEach(t => add(got ? t.paid_by_month : t.by_month, "bank"));
  let keys = Object.keys(rows).sort();
  if (period !== "all") {
    const y = period === "12m" ? null : period, end = new Date(v.asof.slice(0, 7) + "-01T00:00:00");
    keys = y ? Array.from({length: 12}, (_, m) => `${y}-${String(m + 1).padStart(2, "0")}`).filter(k => k <= v.asof.slice(0, 7))
      : Array.from({length: 12}, (_, m) => { const x = new Date(end.getFullYear(), end.getMonth() - 11 + m, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; });
  }
  return keys.map(k => { const r = rows[k] || {k, fd: 0, lend: 0, bank: 0}; return Object.assign(r, {net: r.fd + r.lend - r.bank}); });
}
function niceTop(max) { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); for (const m of [1, 1.5, 2, 3, 4, 5, 7.5, 10]) if (m * p >= max) return m * p; return 10 * p; }
/** Bars up: what deposits and loans earned, stacked. Bars down: the bank's interest. */
function chart(el, rows) {
  root.MMFit(el, () => chart(el, rows));
  if (!rows.some(r => r.fd || r.lend || r.bank)) { el.innerHTML = `<p class="hint">Nothing in this period.</p>`; return; }
  const W = Math.max(260, Math.round(el.clientWidth || 340)), L = 42, R = 4, T = 8, B = 22;
  const up = niceTop(Math.max(...rows.map(r => Math.max(0, r.fd) + Math.max(0, r.lend)))), hasDown = rows.some(r => r.bank > 0), down = hasDown ? Math.max(...rows.map(r => r.bank)) * 1.08 : 0;
  const H = 190, ph = H - T - B, y = v => T + ph * (up - v) / (up + down), bw = (W - L - R) / rows.length, w = Math.min(24, Math.max(4, bw * .62)), every = Math.ceil(rows.length / Math.max(3, Math.floor((W - L) / 46)));
  const bar = (x, a, b, color, round) => { const top = Math.min(a, b), h = Math.abs(a - b); if (h < .5) return ""; const q = Math.min(4, h, w / 2);  // the data end is rounded
    return round > 0 ? `<path d="M${x},${top + h}V${top + q}Q${x},${top} ${x + q},${top}H${x + w - q}Q${x + w},${top} ${x + w},${top + q}V${top + h}Z" fill="${color}"/>`
      : round < 0 ? `<path d="M${x},${top}V${top + h - q}Q${x},${top + h} ${x + q},${top + h}H${x + w - q}Q${x + w},${top + h} ${x + w},${top + h - q}V${top}Z" fill="${color}"/>` : `<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="${color}"/>`; };
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Interest by ${st.period === "all" ? "year" : "month"}; the table below has the same numbers">`;
  [up, up / 2, 0].forEach(v => { s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(${v ? "--grid" : "--axis"})"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${ui.short(v)}</text>`; });
  rows.forEach((r, n) => {
    const x = L + n * bw + (bw - w) / 2, fd = Math.max(0, r.fd), lend = Math.max(0, r.lend), gap = fd && lend ? 2 : 0;
    s += `<g><title>${esc(monthName(r.k, true))}: deposits ${inr(r.fd)}, lending ${inr(r.lend)}, bank −${inr(r.bank)}, yours ${inr(r.net)}</title>`
      + bar(x, y(0), y(fd), C_FD, lend ? 0 : 1) + bar(x, y(fd) - gap, Math.min(y(fd) - gap, y(fd + lend)), C_LEND, 1) + (r.bank > 0 ? bar(x, y(0) + 1, y(-r.bank), C_BANK, -1) : "")
      + `<rect x="${L + n * bw}" y="${T}" width="${bw}" height="${ph}" fill="transparent"/></g>`;
    if (n % every === 0) s += `<text x="${L + n * bw + bw / 2}" y="${H - 5}" text-anchor="middle">${esc(st.period === "all" ? r.k : new Date(r.k + "-01T00:00:00").toLocaleDateString("en-IN", {month: "short"}).slice(0, 3))}</text>`;
  });
  el.innerHTML = s + "</svg>";
}
/** Dates ahead (and anything past that is still open), soonest first. A plain list, no alerts. */
function coming(v, f) {
  const out = [];
  f.live.forEach(i => { if (i.matures_on) out.push({date: i.matures_on, inv: i.id, what: `${i.name} ${i.matured ? "matured" : i.auto_renew === "yes" ? "renews" : "matures"}`, sub: i.owed ? `${inr(i.owed)} owed to the bank on it` : i.institution, amount: i.maturity_value}); });
  f.open.forEach(l => { if (l.due_date) out.push({date: l.due_date, loan: l.id, what: `${l.borrower} ${l.due_date < v.asof ? "was to return the money" : "returns the money"}`, sub: `to collect ${at(v.asof)}`, amount: l.total_due}); });
  v.takings.forEach(t => { if (!t.settled && t.due_date) out.push({date: t.due_date, take: t.id, what: `Pay back ${t.inv_name}`, sub: `to pay back ${at(v.asof)}`, amount: t.total_due}); });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
function flow(v) {
  const block = (i, takes) => `<div class="mc-fd"><div ${tap(`data-inv="${esc(i.id)}"`)}><div class="m"><i class="mc-dot" style="background:${C_FD}"></i><b>${fdName(i)}</b>
      <div class="mc-sub">${esc([fdNo(i), i.institution, `earns ${pct(i.rate_now)}`].filter(Boolean).join(" · "))}</div></div><div class="n"><b>${inr(i.value_today)}</b><div class="mc-sub">${i.status === "closed" ? "closed" : `value ${at(v.asof)}`}</div></div></div>
    <div class="mc-br">${takes.map(t => { const ks = v.links.filter(k => k.taking_id === t.id);
      return `<div ${tap(`data-take="${esc(t.id)}"`)}><div class="m"><i class="mc-dot" style="background:${C_BANK}"></i>Took <b>${inr(t.amount)}</b> at ${pct(t.rate)}<div class="mc-sub">${d8(t.date)}${t.note ? ` · ${esc(t.note)}` : ""}</div></div>
          <div class="n"><b>${inr(t.settled ? t.paid : t.total_due)}</b><div class="mc-sub">${t.settled ? "paid back" : "to pay back"}</div></div></div>
        ${ks.length ? `<div class="mc-br">${ks.map(k => `<div ${tap(`data-loan="${esc(k.loan_id)}"`)}><div class="m"><i class="mc-dot" style="background:${C_LEND}"></i><b>${esc(k.borrower)}</b> got ${inr(k.amount)} at ${pct(k.loan_rate)}
          ${k.loan_status === "closed" ? `<div class="mc-sub">closed</div>` : ""}</div><div class="n"><b>${signed(k.profit)}</b><div class="mc-sub">profit so far</div></div></div>`).join("")}</div>` : ""}`; }).join("")}</div></div>`;
  const part = settled => v.investments.map(i => [i, v.takings.filter(t => t.inv_id === i.id && t.settled === settled)]).filter(x => x[1].length).map(x => block(...x)).join("");
  const now = part(false), past = part(true), own = v.loans.filter(l => l.status !== "closed" && !l.link_count), idle = v.investments.filter(i => i.status !== "closed" && !i.taken_open);
  return `${now || `<p class="hint">No LD/AD loan is running right now. Open an investment and use “Take LD/AD Loan”.</p>`}
    ${past ? `<details><summary>Already paid back</summary>${past}</details>` : ""}
    ${own.length || idle.length ? `<p class="hint">Not connected: ${[own.length && `${own.length} loan${own.length > 1 ? "s" : ""} from your own money (${inr(total(own, "total_due"))})`, idle.length && `${idle.length} investment${idle.length > 1 ? "s" : ""} with nothing taken (${inr(total(idle, "value_today"))})`].filter(Boolean).join(", ")}.</p>` : ""}`;
}
function renderSummary(el, d) {
  // A filter whose value no longer exists (renamed, deleted, made private) is dropped.
  const opts = {owner: uniq([...d.investments, ...d.loans].map(ui.ownerOf)), bank: uniq(d.investments.map(bankOf)), borrower: uniq(d.loans.map(l => l.borrower)),
    tag: uniq([...d.investments, ...d.loans, ...d.takings].flatMap(x => tagsOf(x.tags)))};
  Object.keys(opts).forEach(k => { if (st[k] && !opts[k].includes(st[k])) st[k] = ""; });
  if (!d.investments.length && !d.loans.length) { el.innerHTML = `<div class="empty"><b>Nothing to add up yet</b>Add an investment or a loan and your total appears here.</div>`; return; }
  const v = filtered(d), f = figures(v), on = st.owner || st.bank || st.borrower || st.tag;
  const years = uniq([...v.investments.flatMap(i => Object.keys(i.by_month)), ...v.loans.flatMap(l => Object.keys(l.by_month))].map(m => m.slice(0, 4))).reverse();
  if (!["12m", "all"].includes(st.period) && !years.includes(st.period)) st.period = "12m";
  const rows = earnings(v), sum = k => total(rows, k);
  const profit = v.loans.filter(l => l.link_count), next = coming(v, f), shown = st.all ? next : next.slice(0, 5);
  const part = (x, sign) => x >= 0.5 ? `${sign} ${inr(x)}` : inr(0), cell = x => Math.abs(x) >= 0.5 ? inr(x) : "–";
  // Whole rupees first, then add: every total on the page is exactly the sum of the numbers beside it.
  const R = Math.round, src = sources(d, v, f), n = {fp: R(f.fdPrin), fi: R(f.fdInt), lp: R(f.lent), li: R(f.due), bp: R(f.owedPrin), bi: R(f.owedInt)}, fromFd = Math.min(n.lp, R(src.fromFd)), own = n.lp - fromFd;
  const inFd = n.fp + n.fi, people = n.lp + n.li, bank = n.bp + n.bi, net = inFd + people - bank, scale = Math.max(inFd, people, bank, 1), allFd = f.live.every(i => i.kind === "FD");
  const FD = allFd ? "bank FDs" : "investments", fds = allFd ? "FDs" : "investments", count = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`, neg = (x, s) => x ? `${s}${inr(x)}` : inr(0), sg = x => x < 0 ? `−${inr(-x)}` : inr(x);
  const split = (c, p, i, max, cls = "") => `<div class="mc-br2 ${cls}" style="--k:${c}" aria-hidden="true">${p > 0 ? `<i class="mc-p" style="flex:${p}" title="Principal ${inr(p)}"></i>` : ""}${i > 0 ? `<i class="mc-i" style="flex:${i}" title="Interest ${inr(i)}"></i>` : ""}${max - Math.max(0, p) - Math.max(0, i) > 0 ? `<span style="flex:${max - Math.max(0, p) - Math.max(0, i)}"></span>` : ""}</div>`;
  const line = (c, name, sub, p, i, s = "", of = "") => `<div class="mc-tr"><div class="nm"><i class="mc-dot" style="background:${c}"></i>${name}<small>${sub}</small></div><div class="br">${split(c, p, i, scale)}</div>
      <div class="c p"><small>Principal</small>${s ? neg(p, s) : sg(p)}</div><div class="c i"><small>Interest</small>${s ? neg(i, s) : sg(i)}</div><div class="c t">${s ? neg(p + i, s) : sg(p + i)}</div>${of ? `<div class="of">${of}</div>` : ""}</div>`;
  const openT = v.takings.filter(t => !t.settled).length;
  // Who has the money: one bar each, biggest first.
  const each = {}; f.open.forEach(l => { const k = st.borrower ? l.id : l.borrower, x = each[k] = each[k] || {name: l.borrower, p: 0, i: 0, fd: 0, ids: [], day: l.start_date}; x.p += l.outstanding; x.i += Math.max(0, l.interest_due); x.fd += src.byLoan[l.id] || 0; x.ids.push(l.id); });
  const byPeople = st.who === "people" && f.open.length > 0 || !f.live.length;
  const holders = (byPeople ? Object.values(each).map(x => ({name: x.name, p: x.p, i: x.i, c: C_LEND, go: x.ids.length > 1 ? `data-pick="${esc(x.name)}"` : `data-loan="${esc(x.ids[0])}"`,
      sub: [st.borrower ? `lent ${d8(x.day)}` : x.ids.length > 1 && `${x.ids.length} loans`, x.fd >= .5 && `${x.p - x.fd < .5 ? "all" : inr(x.fd)} from ${fds}`]}))
    : f.live.map(i => { const q = i.payout === "payout" ? 0 : i.interest_earned; return {name: i.name, p: i.value_today - q, i: q, c: C_FD, go: `data-inv="${esc(i.id)}"`, sub: [i.owed >= .5 && `${inr(i.owed)} owed to the bank`]}; })).sort((a, b) => b.p + b.i - a.p - a.i);
  const most = Math.max(1, ...holders.map(h => Math.max(0, h.p) + Math.max(0, h.i))), seen = st.whoAll ? holders : holders.slice(0, 6);
  const filter = (k, label) => `<select data-f="${k}" aria-label="${label}"><option value="">${label}</option>${opts[k].map(o => `<option${o === st[k] ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  el.innerHTML = `<div class="mc-filters">${filter("owner", "Everyone's money")}${filter("bank", "All banks")}${filter("borrower", "All borrowers")}${opts.tag.length ? filter("tag", "All tags") : ""}</div>
  <div class="mc-page">
    <section class="mc-hero w"><div class="l">${on ? "Total for this filter" : "Your money after paying the bank"}${d.asof === ui.today() ? "" : `, ${at(d.asof)}`}</div><div class="v">${sg(net)}</div>
      <div class="mc-eq"><div><span>In ${FD}</span><b>${part(inFd, "+")}</b></div><div><span>With people</span><b>${part(people, "+")}</b></div><div><span>Owed to the bank</span><b>${part(bank, "−")}</b></div></div></section>
    ${on && (st.bank || st.borrower || st.tag) ? `<p class="hint w" style="margin:-4px 4px 0">A filter also keeps what is connected to it, and counts those deposits and loans in full.</p>` : ""}
    <section class="card w"><h2>Principal and interest</h2>
      <div class="mc-key"><span><i class="mc-p"></i>Principal</span><span><i class="mc-i"></i>Interest</span></div>
      <div class="mc-tb"><div class="mc-tr hd" aria-hidden="true"><span></span><span></span><span>Principal</span><span>Interest</span><span>Total</span></div>
        ${line(C_FD, `In ${FD}`, count(f.live.length, "deposit"), n.fp, n.fi)}
        ${line(C_LEND, "With people", count(f.open.length, "loan"), n.lp, n.li, "", fromFd ? `<div class="mc-of"><div><span>Principal taken from your ${fds}</span><b>${inr(fromFd)}</b></div><div><span>Principal from your own money</span><b>${inr(own)}</b></div></div>` : "")}
        ${bank ? line(C_BANK, "You owe the bank", `${count(openT, "amount")} taken from ${fds}`, n.bp, n.bi, "−") : ""}
        <div class="mc-tr sum"><div class="nm">Yours<small>${bank ? "after paying the bank" : "all together"}</small></div><div class="br"></div><div class="c p"><small>Principal</small>${sg(n.fp + n.lp - n.bp)}</div><div class="c i"><small>Interest</small>${sg(n.fi + n.li - n.bi)}</div><div class="c t">${sg(net)}</div></div></div>
      <p class="hint">Principal is what you put in, lent or took. Interest is what has built up and is not paid yet; when a deposit renews, the interest added to it still counts as interest here.${f.paidOut >= .5 ? ` Your deposits also paid out ${inr(f.paidOut)} of interest to you.` : ""}</p></section>
    <div class="mc-col">
    ${n.bp || fromFd ? `<section class="card mc-o1"><h2>Where the money with people came from</h2><p class="hint">${n.lp ? fromFd ? `<b>${Math.round(fromFd / n.lp * 100) || "Under 1"}%</b> of the principal with people was taken from your ${fds}.${own ? " The rest is your own money." : ""}` : "None of it is linked to money you took, so all of it counts as your own." : "Nothing is with people now."}</p>
      <div class="mc-flow" data-flow></div>${src.idle >= .5 ? `<p class="hint">${inr(src.idle)} you took is not linked to a loan. If you lent it, open that loan and link it, so it counts here.</p>` : ""}</section>` : ""}
    <section class="card mc-o4"><h2>How your money is connected</h2>${v.takings.length ? `<p class="hint">Deposit, then money taken from it, then who it was lent to. Tap any line to open it.</p>` : ""}${flow(v)}</section>
    ${profit.length ? `<section class="card mc-o5"><h2>Profit on loans made with the bank's money</h2><div class="mc-list">${profit.map(l => `<div ${tap(`data-loan="${esc(l.id)}"`)}><div class="m"><b>${esc(l.borrower)}</b>
        <div class="mc-sub">pays ${inr(l.interest_accrued)}, bank takes ${inr(l.bank_interest)}</div></div><div class="n"><b>${signed(l.profit)}</b><div class="mc-sub">received ${signed(l.profit_received)}</div></div></div>`).join("")}
      ${profit.length > 1 ? `<div class="mc-row"><div class="m"><b>Total</b></div><div class="n"><b>${signed(total(profit, "profit"))}</b><div class="mc-sub">received ${signed(total(profit, "profit_received"))}</div></div></div>` : ""}</div>
      <p class="hint">Profit is what each loan has earned so far. Received is what has actually been paid, on both sides.</p></section>` : ""}
    <section class="card mc-o6"><h2>Coming up</h2>${next.length ? `<div class="mc-list">${shown.map(e => `<div ${tap(e.inv ? `data-inv="${esc(e.inv)}"` : e.loan ? `data-loan="${esc(e.loan)}"` : `data-take="${esc(e.take)}"`)}><div class="m"><b>${esc(e.what)}</b>
        <div class="mc-sub">${d8(e.date)}</div></div><div class="n"><b>${inr(e.amount)}</b><div class="mc-sub">${esc(e.sub || "")}</div></div></div>`).join("")}</div>${next.length > shown.length ? `<p><button type="button" class="${ui.btn} sm" data-more="1">Show all ${next.length}</button></p>` : ""}`
      : `<p class="hint">No dates ahead.</p>`}</section>
    </div><div class="mc-col">
    <section class="card mc-o2"><h2>Who has your money</h2>
      ${f.live.length && f.open.length ? `<div class="mc-ctl"><div class="mc-seg" role="group" aria-label="What to list">${[["people", "People"], ["fd", allFd ? "FDs" : "Investments"]].map(([k, l]) => `<span role="button" tabindex="0" data-who="${k}" aria-pressed="${byPeople === (k === "people")}">${l}</span>`).join("")}</div></div>` : ""}
      ${seen.map(h => `<div class="mc-who mc-tap" role="button" tabindex="0" ${h.go}><div class="l"><span>${esc(h.name)}</span><b>${sg(R(h.p) + R(h.i))}</b></div>${split(h.c, h.p, h.i, most, "s")}
        <div class="mc-sub">${[`Principal ${inr(h.p)}`, `interest ${sg(R(h.i))}`, ...h.sub].filter(Boolean).join(" · ")}</div></div>`).join("") || `<p class="hint">Nothing here.</p>`}
      ${holders.length > 6 ? `<p><button type="button" class="${ui.btn} sm" data-whoall="1">${st.whoAll ? "Show fewer" : `Show all ${holders.length}`}</button></p>` : ""}</section>
    <section class="card mc-o3"><h2>Interest by ${st.period === "all" ? "year" : "month"}</h2>
      <div class="mc-ctl"><div class="mc-seg" role="group" aria-label="What to count">${[["earned", "Earned"], ["got", "Received"]].map(([k, l]) => `<span role="button" tabindex="0" data-mode="${k}" aria-pressed="${st.mode === k}">${l}</span>`).join("")}</div>
        <select class="mc-per" data-per aria-label="Period"><option value="12m">Last 12 months</option>${years.map(y => `<option value="${y}"${st.period === y ? " selected" : ""}>${y}</option>`).join("")}<option value="all"${st.period === "all" ? " selected" : ""}>All years</option></select></div>
      <div class="mc-leg">${[["fd", C_FD, "Deposits"], ["lend", C_LEND, "Lending"], ["bank", C_BANK, "Bank's interest"]].filter(x => rows.some(r => r[x[0]])).map(x => `<span><i style="background:${x[1]}"></i>${x[2]}</span>`).join("")}</div>
      <div class="mc-chart" data-chart></div>
      <div class="mc-scroll"><table><thead><tr><th>${st.period === "all" ? "Year" : "Month"}</th><th>Deposits</th><th>Lending</th><th>Bank</th><th>Yours</th></tr></thead>
        <tbody>${[...rows].reverse().filter(r => r.fd || r.lend || r.bank).map(r => `<tr><td>${esc(monthName(r.k))}</td><td>${cell(r.fd)}</td><td>${cell(r.lend)}</td><td>${r.bank ? "−" + inr(r.bank) : "–"}</td><td><b>${minus(r.net)}</b></td></tr>`).join("") || `<tr><td colspan="5">Nothing in this period</td></tr>`}</tbody>
        <tfoot><tr><td>Total</td><td>${cell(sum("fd"))}</td><td>${cell(sum("lend"))}</td><td>${sum("bank") ? "−" + inr(sum("bank")) : "–"}</td><td>${minus(sum("net"))}</td></tr></tfoot></table></div>
      <p class="hint">${st.mode === "earned" ? "Earned counts interest as it builds up, received or not." : "Received counts money that reached you: interest borrowers paid, interest paid out by the bank, and deposits you closed, minus interest you paid the bank."}</p></section>
    </div>
  </div>`;
  const again = () => renderSummary(el, d);
  el.querySelectorAll("[data-f]").forEach(x => x.onchange = () => { st[x.dataset.f] = x.value; again(); });
  el.querySelector("[data-per]").onchange = e => { st.period = e.target.value; again(); };
  wire(el, "mode", m => { st.mode = m; again(); el.querySelector(`[data-mode="${m}"]`).focus(); });
  wire(el, "who", k => { st.who = k; st.whoAll = false; again(); el.querySelector(`[data-who="${k}"]`).focus(); });
  wire(el, "whoall", () => { st.whoAll = !st.whoAll; again(); });
  wire(el, "pick", b => { st.borrower = b; again(); scrollTo(0, 0); });
  wire(el, "more", () => { st.all = true; again(); });
  wire(el, "inv", invDetail); wire(el, "take", takeDetail); wire(el, "loan", ui.openLoan);
  chart(el.querySelector("[data-chart]"), rows);
  const fl = el.querySelector("[data-flow]");
  if (fl) sankey(fl, [{k: "fd", l: `Taken from ${fds}`, v: f.owedPrin, c: C_BANK}, {k: "x", l: "Other deposits", v: src.otherFd, c: C_REST}, {k: "own", l: "Your own money", v: src.own, c: C_OWN}],
    [{k: "p", l: "With people", v: f.lent, c: C_LEND}, {k: "o", l: "With other people", v: src.otherPeople, c: C_REST}, {k: "n", l: "Not linked", v: src.idle, c: C_REST}],
    [["fd", "p", src.both], ["fd", "o", src.otherPeople], ["fd", "n", src.idle], ["x", "p", src.otherFd], ["own", "p", src.own]]);
  balance(el);
}
/** Wide screens: the first card of each column stays, every other card goes to the column that is shorter so far. */
function balance(el) {
  const cols = [...el.querySelectorAll(".mc-col")];
  if (cols.length < 2 || getComputedStyle(cols[0]).display === "contents") return;
  const rest = [...cols[0].children].slice(1), h = [cols[0].firstElementChild.offsetHeight, [...cols[1].children].reduce((s, c) => s + c.offsetHeight + 14, 0)];
  rest.forEach(card => { const tall = card.offsetHeight + 14, n = h[1] < h[0] ? 1 : 0; cols[n].append(card); h[n] += tall; });
}
// ------------------------------------------------------------------ lending: filter by borrower (one or several names)
const whoKey = l => String(l.borrower || "").trim().toLowerCase();  // "Ravi" and "ravi " are the same person
/** Each borrower once: {key, name, n}, A to Z. */
function borrowers(loans) {
  const m = {};
  loans.forEach(l => { const k = whoKey(l); (m[k] = m[k] || {key: k, name: String(l.borrower || "").trim(), n: 0}).n++; const t = String(l.borrower || "").trim(); if (m[k].name === k && t !== k) m[k].name = t; });
  return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: "base"}));
}
/** Names chosen before that no longer exist (renamed or deleted) are dropped, so they can't hide everything. */
function pruneWho(loans, set) { const have = new Set(loans.map(whoKey)); [...set].forEach(k => { if (!have.has(k)) set.delete(k); }); }
/** "All borrowers", "Ravi", "Ravi, Gita" or "3 borrowers". */
function whoText(loans, set) {
  const on = borrowers(loans).filter(b => set.has(b.key));
  return !on.length ? "All borrowers" : on.length <= 2 ? on.map(b => b.name).join(", ") : `${on.length} borrowers`;
}
/** Tick list with a search box, drawn into `el`. Changes `set` and calls `changed` at every tick. */
function whoPicker(el, loans, set, changed) {
  const all = borrowers(loans);
  el.innerHTML = `${all.length > 6 ? `<input type="search" class="mc-find" placeholder="Find a name" aria-label="Find a name" autocomplete="off">` : ""}
    <div class="mc-pick" role="group" aria-label="Borrowers">${all.map((b, i) => `<label class="mc-opt"><input type="checkbox" data-who="${i}"${set.has(b.key) ? " checked" : ""}><span class="nm">${esc(b.name)}</span><span class="ct">${b.n} loan${b.n > 1 ? "s" : ""}</span></label>`).join("")}
    <div class="mc-none" hidden>No borrower with that name</div></div>`;
  const rows = [...el.querySelectorAll(".mc-opt")], find = el.querySelector(".mc-find"), none = el.querySelector(".mc-none");
  el.querySelector(".mc-pick").addEventListener("change", e => { const b = all[+e.target.dataset.who]; if (!b) return; e.target.checked ? set.add(b.key) : set.delete(b.key); changed(); });
  if (find) {
    find.addEventListener("input", () => { const q = find.value.trim().toLowerCase(); let n = 0; rows.forEach((r, i) => { r.hidden = !all[i].key.includes(q); if (!r.hidden) n++; }); none.hidden = n > 0; });
    // Enter ticks the only name left instead of closing the window.
    find.addEventListener("keydown", e => { if (e.key !== "Enter") return; e.preventDefault(); const left = rows.filter(r => !r.hidden); if (left.length === 1) left[0].querySelector("input").click(); });
  }
  return () => el.querySelectorAll("[data-who]").forEach(x => { x.checked = set.has(all[+x.dataset.who].key); });  // redraw the ticks
}
const isWho = (l, set) => !set.size || set.has(whoKey(l));
// ------------------------------------------------------------------ lending: simple or compound interest
const LOAN_TYPES = [["simple", "Simple"], ["yearly", "Compound, yearly"], ["half-yearly", "Compound, half-yearly"], ["quarterly", "Compound, quarterly"], ["monthly", "Compound, monthly"]];
const EVERY = {yearly: "year", "half-yearly": "6 months", quarterly: "3 months", monthly: "month"};
const loanWord = l => METHOD_WORD[l.interest_method] || METHOD_WORD.simple;
/** Under the loan form: what the choice means for this amount. `rate` is per year; `was` is the type of a loan being edited. */
function loanTypeHint(p, rate, type, was) {
  const n = PER_YEAR[type] || 0, after = y => inr(p * (n ? Math.pow(1 + rate / 100 / n, n * y) : 1 + rate / 100 * y));
  const moved = was !== undefined && was !== type ? `<br><b>This works the loan out again from the date lent.</b>` : "";
  if (!n) return moved;
  return `<br>Interest not paid is added every ${EVERY[type]} and then earns interest too.${p && rate ? ` If nothing is paid: <b>${after(1)}</b> after 1 year, <b>${after(2)}</b> after 2 years.` : ""}${moved}`;
}
/** Under the payment form: what accepting this amount does. `r` = {due_before, discount, due_after} from the preview. */
function discountText(r, day, clear, amount) {
  const out = [`Interest owed on ${d8(day)}: <b>${inr(r.due_before, 2)}</b> · paid <b>${inr(amount || 0, 2)}</b>`];
  out.push(r.discount >= 0.005 ? `Discount${clear > ui.today() ? ` by ${d8(clear)}` : ""}: <b>${inr(r.discount, 2)}</b>` : "No discount: the amount already covers it.");
  if (clear > day) out.push(`No interest is owed until ${d8(clear)}; it starts again after that.`);
  else if (clear && clear < day && r.due_after > 0.005) out.push(`Interest from ${d8(clear)} to ${d8(day)} stays owed: ${inr(r.due_after, 2)}.`);
  if (r.due_after < -0.005) out.push(`${inr(-r.due_after, 2)} more than needed is kept as interest paid in advance.`);
  return out.join("<br>");
}
/** Two facts about an open loan: when money last came, and the date interest is clear up to (with the days since).
 *  {paid, clear, cls}: cls is "red" when the interest is unpaid for `late` days or more, "amber" when unpaid, "green" when clear. */
function payState(l, late) {
  const days = n => `${n} day${n === 1 ? "" : "s"}`;
  const paid = l.last_payment ? (l.days_since_payment <= 0 ? "Paid today" : `Paid ${days(l.days_since_payment)} ago`) : "No payment yet";
  const n = l.days_unpaid || 0, clear = l.interest_clear_to ? d8(l.interest_clear_to) : "";
  return {paid, cls: n === 0 ? "green" : n >= late ? "red" : "amber",
    clear: n === 0 ? `Interest clear up to ${clear}` : `Interest unpaid ${days(n)} · since ${clear}`, short: n === 0 ? `clear to ${clear}` : `unpaid ${n}d since ${clear}`};
}
/** Extra words for one entry of a loan: a discount and the date interest is clear up to. */
const entryNote = p => [p.discount >= 0.005 && `discount ${inr(p.discount, 2)}`, p.kind === "interest" && p.clear_to && `clear up to ${d8(p.clear_to)}`].filter(Boolean).join(" · ");
/** In the loan window, for a loan that compounds. */
const loanTypeNote = l => EVERY[l.interest_method] ? ` Interest not paid is added every ${EVERY[l.interest_method]}, counted from the date lent, and then earns interest too.` : "";
// ------------------------------------------------------------------ restore a backup: Merge or Replace
const restoreChoice = () => `<div class="${ui.grid}" role="radiogroup" aria-label="How to load it">
    <label class="check full mc-mode"><input type="radio" name="mode" value="merge" checked><span><b>Merge</b><small>Adds what is in the file and updates entries that already exist. Nothing is deleted.</small></span></label>
    <label class="check full mc-mode"><input type="radio" name="mode" value="replace"><span><b>Replace</b><small>Deletes all investments and lending first, then loads the file.</small></span></label></div>`;
/** The question before Replace: exactly what goes and what comes. */
function replaceWarning(data, invs, loans) {
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`, has = k => Array.isArray(data && data[k]) ? data[k].length : 0;
  return `Replace deletes everything on Investments and Lending first:\n• ${n(invs, "investment", "investments")}\n• ${n(loans, "loan", "loans")} with all payments\n\nThe file contains ${n(has("investments"), "investment", "investments")} and ${n(has("loans"), "loan", "loans")}.${loans && !has("loans") ? "\nIt has NO loans, so your lending would be gone." : invs && !has("investments") ? "\nIt has NO investments, so yours would be gone." : ""}\n\nDelete and replace?`;
}
return {payState, discountText, entryNote, takeFields, takeData, takeNote, loanTypes: LOAN_TYPES, loanWord, loanTypeHint, loanTypeNote, restoreChoice, replaceWarning, borrowers, pruneWho, whoText, whoPicker, isWho, invDetail, takeForm, takeDetail, linkForm, loanPart, wireLoanPart, renderSummary, methods: METHODS, test: {filtered, figures, funding, sources, earnings, coming, st}};
};
})(typeof window !== "undefined" ? window : globalThis);
