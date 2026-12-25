/* Money Manager – phone core: interest maths, local store, family sync.
 * A line-by-line port of finance_core.py + family_sync.py (desktop), so a phone is just another
 * family device: same numbers, same rules ("whose money", "only me", archive, conflicts), same protocol.
 * No dependencies. Works in browsers and in tests.
 */
(function (root) {
"use strict";

const COMPOUNDING = {monthly: 12, quarterly: 4, "half-yearly": 2, yearly: 1, simple: 0};
const PAY_KINDS = ["interest", "repayment", "topup"];
const INV_KINDS = ["FD", "RD", "Bond", "PPF", "NSC", "Post office", "Other"];
const INV_FIELDS = ["kind", "name", "institution", "holder", "principal", "rate", "compounding", "payout", "start_date",
  "maturity_date", "tags", "notes", "status", "closed_date", "closed_amount", "owner", "private",
  "fd_number", "auto_renew", "renew_count", "renewals", "take_rate", "take_compounding"];
// Left out of an upload while never set on this device, so a copy that doesn't have them yet can't blank them.
const OPTIONAL_FIELDS = ["fd_number", "auto_renew", "renew_count", "renewals", "take_rate", "take_compounding", "interest_type", "clear_to"];
const PERIOD_MONTHS = {yearly: 12, "half-yearly": 6, quarterly: 3, monthly: 1};  // loans that compound
const LOAN_FIELDS = ["borrower", "middleman", "principal", "rate", "rate_unit", "start_date", "due_date", "tags", "notes",
  "status", "closed_date", "close_note", "owner", "private", "interest_type"];
const PAY_FIELDS = ["loan_id", "date", "amount", "kind", "note", "entered_at", "clear_to"];
const TAKE_FIELDS = ["inv_id", "date", "amount", "rate", "compounding", "due_date", "note", "tags", "entered_at"];
const BACK_FIELDS = ["taking_id", "inv_id", "date", "amount", "mode", "note", "entered_at"];
const LINK_FIELDS = ["taking_id", "inv_id", "loan_id", "amount", "entered_at"];
const TAKE_RATE = 14;  // what banks usually charge for money taken against a deposit; can be changed per FD and each time
const TABLES = {investments: INV_FIELDS, loans: LOAN_FIELDS, payments: PAY_FIELDS, takings: TAKE_FIELDS, paybacks: BACK_FIELDS, links: LINK_FIELDS};
const SYNC_SCHEMA = 4;  // 4: interest discounts (clear_to). 3: loans that compound. 2: money taken from FDs, paid back and linked to loans. A lower number downloads everything once more.

class ValidationError extends Error {}
class FamilyError extends Error { constructor(msg, code = "error") { super(msg); this.code = code; } }

// ------------------------------------------------------------------ small helpers
const r2 = x => Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
function d(s, field = "date") {
  const v = String(s ?? "").slice(0, 10), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) { const t = Date.UTC(+m[1], +m[2] - 1, +m[3]); const back = new Date(t);
    if (back.getUTCFullYear() === +m[1] && back.getUTCMonth() === +m[2] - 1 && back.getUTCDate() === +m[3]) return v; }
  throw new ValidationError(`${field}: use a valid date (DD-MM-YYYY)`);
}
/** "2026-12-05" -> "05-12-2026", how dates are shown everywhere (they are stored the first way). */
const dmy = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s ?? "")); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(s ?? ""); };
/** Per year unless it says per month. An edit that doesn't send the unit keeps the old one. */
const rateUnit = (v, old) => { v = String(v ?? "").trim().toLowerCase(); return !v ? old || "year" : v.includes("mo") ? "month" : "year"; };
const dayNum = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
const daysBetween = (a, b) => Math.round(dayNum(b) - dayNum(a));
const minD = (a, b) => (a < b ? a : b);
function num(v, field, lo = null, hi = null) {
  const s = String(v ?? "").replace(/,/g, "").replace(/₹/g, "").trim();
  const x = s === "" ? NaN : Number(s);
  if (!isFinite(x)) throw new ValidationError(`${field}: enter a number`);
  if ((lo !== null && x < lo) || (hi !== null && x > hi)) throw new ValidationError(`${field}: must be between ${lo} and ${hi}`);
  return r2(x);
}
function tags(v) {
  const items = Array.isArray(v) ? v : String(v ?? "").split(","), seen = [];
  items.map(t => String(t).trim()).forEach(t => { if (t && !seen.some(s => s.toLowerCase() === t.toLowerCase())) seen.push(t); });
  return seen.join(", ");
}
const flag = v => ["1", "true", "on", "yes"].includes(String(v).toLowerCase()) ? 1 : 0;
const rs = x => "₹" + x.toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const str = v => String(v ?? "").trim();
// Same shape as Python's datetime.now(timezone.utc).isoformat(timespec="microseconds")
const nowUtc = () => new Date().toISOString().replace("Z", "000+00:00");
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("")).replace(/-/g, "").slice(0, 16);
const whenText = s => { const t = new Date(s || NaN), p = n => String(n).padStart(2, "0"); return isNaN(t) ? "just now" : `${p(t.getDate())}-${p(t.getMonth() + 1)}-${t.getFullYear()} ${p(t.getHours())}:${p(t.getMinutes())}`; };
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

// ------------------------------------------------------------------ investments
const iso = t => new Date(t).toISOString().slice(0, 10);
const addDays = (s, n) => iso((dayNum(s) + n) * 864e5);
/** Same day k months later (the month's last day when that day doesn't exist). */
function addMonths(s, k) {
  const m = +s.slice(0, 4) * 12 + +s.slice(5, 7) - 1 + k, y = Math.floor(m / 12), mo = m - y * 12;
  return `${String(y).padStart(4, "0")}-${String(mo + 1).padStart(2, "0")}-${String(Math.min(+s.slice(8, 10), new Date(Date.UTC(y, mo + 1, 0)).getUTCDate())).padStart(2, "0")}`;
}
/** Whole years from start to on, plus the days left over / 365. */
function years(start, on) {
  if (on <= start) return 0;
  let full = +on.slice(0, 4) - +start.slice(0, 4);
  if (addMonths(start, 12 * full) > on) full--;
  return full + Math.min(1, daysBetween(addMonths(start, 12 * full), on) / 365);
}
const perYear = (c, def = 4) => Object.prototype.hasOwnProperty.call(COMPOUNDING, c) ? COMPOUNDING[c] : def;
/** What one rupee becomes between two dates (compound methods only). */
function growth(rate, start, on, compounding) {
  const n = perYear(compounding), t = n === 1 ? years(start, on) : Math.max(0, daysBetween(start, on)) / 365;
  return Math.pow(1 + rate / 100 / n, n * t);
}
function fdValue(principal, rate, start, on, compounding = "quarterly") {
  if (perYear(compounding) === 0) return principal * (1 + rate / 100 * Math.max(0, daysBetween(start, on)) / 365);
  return principal * growth(rate, start, on, compounding);
}
/** Corrections to renewals: {"1": {rate, amount, moved, fd_number}} (1 = first renewal). */
function fixesOf(inv) {
  try { const f = JSON.parse(inv.renewals || "{}"), out = {};
    if (f && typeof f === "object" && !Array.isArray(f)) Object.keys(f).forEach(k => { if (/^\d+$/.test(k) && f[k] && typeof f[k] === "object" && !Array.isArray(f[k])) out[k] = f[k]; });
    return out;
  } catch (e) { return {}; }
}
/** The deposit as a list of periods: the first one, then one for each renewal up to asof. */
function invPeriods(inv, asof) {
  const start = d(inv.start_date), mat = inv.maturity_date ? d(inv.maturity_date) : null, closed = inv.status === "closed";
  const on = closed && inv.closed_date ? minD(asof, d(inv.closed_date)) : asof;
  let cur = {n: 0, start, end: mat, amount: +inv.principal, rate: +inv.rate, fd_number: inv.fd_number || "", before: null, moved: 0};
  const out = [cur];
  if (!mat || mat <= start || (closed && !inv.closed_date)) return out;
  const most = inv.auto_renew === "yes" ? 1200 : Math.min(1200, parseInt(inv.renew_count || 0, 10) || 0);
  const months = (+mat.slice(0, 4) - +start.slice(0, 4)) * 12 + +mat.slice(5, 7) - +start.slice(5, 7);
  const whole = months > 0 && addMonths(start, months) === mat, days = daysBetween(start, mat), fixes = fixesOf(inv);
  const has = v => v !== null && v !== undefined;
  while (cur.n < most && (closed ? cur.end < on : cur.end <= on)) {
    const n = cur.n + 1, fix = fixes[n] || {};
    const before = inv.payout === "payout" ? cur.amount : fdValue(cur.amount, cur.rate, cur.start, cur.end, inv.compounding);
    const end = whole ? addMonths(start, months * (n + 1)) : addDays(cur.end, days);
    if (end.length !== 10 || end > "9999") break;
    cur = {n, start: cur.end, end, amount: has(fix.amount) ? +fix.amount : before, rate: has(fix.rate) ? +fix.rate : cur.rate,
      fd_number: fix.fd_number || cur.fd_number, before, moved: fix.moved ? 1 : 0, fixed: Object.keys(fix).length > 0};
    out.push(cur);
  }
  return out;
}
const renewalsDone = inv => invPeriods(inv, todayIso()).length - 1;
/** {value, interest earned since the start, money put in} on a date. */
function invAt(inv, periods, on) {
  const paidOut = inv.payout === "payout";
  let putIn = +inv.principal, interest = 0, cur = periods[0];
  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    if (i) {
      if (p.start > on) break;
      if (p.moved) putIn += p.amount - p.before;  // money taken out or added on the renewal day: not interest
      else if (paidOut) interest += p.amount - p.before;
    }
    cur = p;
    if (paidOut) interest += p.amount * (p.rate / 100) * Math.max(0, daysBetween(p.start, p.end ? minD(on, p.end) : on)) / 365;
  }
  if (paidOut) return {value: cur.amount, interest, putIn};
  const value = fdValue(cur.amount, cur.rate, cur.start, cur.end ? minD(on, cur.end) : on, inv.compounding);
  return {value, interest: value - putIn, putIn};
}

function investmentView(row, asof) {
  const inv = Object.assign({}, row);
  const closed = inv.status === "closed" && inv.closed_date, periods = invPeriods(inv, asof), cur = periods[periods.length - 1], end = cur.end;
  const at = invAt(inv, periods, closed ? minD(asof, d(inv.closed_date)) : asof);
  let value = at.value, earned = at.interest, mv = null, mi = null;
  if (closed && inv.closed_amount) { value = +inv.closed_amount; earned = value - at.putIn; }
  if (end) {
    if (inv.payout === "payout") { mv = cur.amount; mi = cur.amount * (cur.rate / 100) * daysBetween(cur.start, end) / 365; }
    else { mv = fdValue(cur.amount, cur.rate, cur.start, end, inv.compounding); mi = mv - cur.amount; }
  }
  const matured = !!(end && asof >= end && inv.status !== "closed");
  return Object.assign(inv, {
    value_today: r2(value), interest_earned: r2(earned),
    maturity_value: mv !== null ? r2(mv) : null, maturity_interest: mi !== null ? r2(mi) : null,
    days_left: end ? daysBetween(asof, end) : null, matured,
    // After renewals these describe the period running now; maturity_date stays the first one.
    period_start: cur.start, matures_on: end, amount_now: r2(cur.amount), rate_now: cur.rate, fd_number_now: cur.fd_number,
    put_in: r2(at.putIn), renewed: cur.n, ask_renewed: matured && inv.auto_renew !== "yes" && inv.auto_renew !== "no",
    take_rate_now: inv.take_rate === null || inv.take_rate === undefined ? TAKE_RATE : +inv.take_rate,
    take_compounding_now: inv.take_compounding || "yearly",
    renewal_list: periods.slice(1).map(p => ({n: p.n, date: p.start, until: p.end, before: r2(p.before), amount: r2(p.amount), rate: p.rate,
      fd_number: p.fd_number, moved: p.moved, fixed: p.fixed})),
  });
}

// ---- interest by month
/** Dates to split [start, end] at: every 1st of a month in between, then end. */
function monthsBetween(start, end) {
  const out = [];
  let x = start.slice(0, 7) + "-01";
  for (;;) { x = addMonths(x, 1); if (x >= end) break; out.push(x); }
  if (end > start) out.push(end);
  return out;
}
const put = (months, day, v) => { const k = day.slice(0, 7); months[k] = (months[k] || 0) + v; };
const tidy = months => { const o = {}; Object.keys(months).sort().forEach(k => { if (Math.abs(months[k]) >= 0.005) o[k] = r2(months[k]); }); return o; };
/** {earned: interest earned by month, got: interest that reached you by month}. Interest added to a deposit
 *  reaches you when it is closed; interest paid out reaches you as it is earned. */
function investmentMonths(inv, asof) {
  const start = d(inv.start_date), closed = inv.status === "closed" && inv.closed_date, on = closed ? minD(asof, d(inv.closed_date)) : asof;
  const periods = invPeriods(inv, asof), earned = {};
  let got = {}, last = 0, total = 0, a = start;
  for (const b of monthsBetween(start, on)) { total = invAt(inv, periods, b).interest; put(earned, a, total - last); last = total; a = b; }
  if (closed && asof >= d(inv.closed_date)) {
    if (inv.closed_amount) { const final = +inv.closed_amount - invAt(inv, periods, on).putIn; put(earned, on, final - total); total = final; }
    if (inv.payout !== "payout") put(got, on, total);
  }
  if (inv.payout === "payout") got = Object.assign({}, earned);
  return {earned: tidy(earned), got: tidy(got)};
}

// ------------------------------------------------------------------ lending
const dailyRate = (rate, unit) => (rate / 100) * (unit === "month" ? 12 : 1) / 365;

const periodOf = t => Object.prototype.hasOwnProperty.call(PERIOD_MONTHS, t || "") ? PERIOD_MONTHS[t] : 0;
/** What to store: null for simple, else how often unpaid interest is added. Anything unknown is simple. */
const interestType = (v, old) => { v = String(v ?? "").trim().toLowerCase(); return periodOf(v) ? v : old ? "simple" : null; };
/** "Interest clear up to" on an interest payment: null = no discount; "" when one is taken away (so every device hears). */
const clearTo = (v, old) => { v = String(v ?? "").trim().slice(0, 10); return v ? d(v, "Interest clear up to") : old ? "" : null; };
/** Same rules as loan_ledger in finance_core.py. `parts` receives [from, to, amount that earned interest]; `months` the
 *  interest of each month after discounts. */
function loanLedger(loan, payments, asof, parts = null, months = null) {
  const start = d(loan.start_date);
  let end = asof;
  if (loan.status === "closed" && loan.closed_date) end = minD(end, d(loan.closed_date));
  const dr = dailyRate(+loan.rate, loan.rate_unit);
  let principal = +loan.principal, lent = principal, due = 0, accrued = 0, paidInt = 0, paidPrin = 0, extra = 0, discount = 0;
  let cursor = start, lastPayment = null, period = 1, carried = 0, free = null, freeBy = null, clearMax = null;  // carried: unpaid interest that earns interest
  const rows = [], segs = [], rowCut = [], step = periodOf(loan.interest_type);  // rowCut: discount given by each payment
  const piece = (a, b) => {
    const base = principal + carried, acc = base * dr * daysBetween(a, b); segs.push([a, b, base * dr]); if (parts) parts.push([a, b, base]);
    const before = due; let cut = 0; due += acc; accrued += acc;
    if (free && a < free) { const cap = Math.max(before, 0); if (due > cap) { cut = due - cap; due = cap; discount += cut; rowCut[freeBy] += cut; } }  // already settled up to `free`
    if (months) put(months, a, acc - cut);
  };
  const earn = until => {
    if (until <= cursor) return;
    let cuts = monthsBetween(cursor, until);
    if (free && cursor < free && free < until) cuts = [...new Set([...cuts, free])].sort();
    let a = cursor; for (const b of cuts) { piece(a, b); a = b; } cursor = until;
  };
  // A payment made on the anniversary itself still counts before the unpaid rest is added.
  const run = to => { while (step && addMonths(start, step * period) < to) { earn(addMonths(start, step * period)); carried = Math.max(due, 0); period++; } earn(to); };
  const sorted = [...payments].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 :
    (a.entered_at || "") < (b.entered_at || "") ? -1 : (a.entered_at || "") > (b.entered_at || "") ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const p of sorted) {
    const pd = d(p.date);
    if (pd > end) continue;
    run(pd);
    const amt = +p.amount;
    let toInt = 0, toPrin = 0, cut = 0;
    if (p.kind === "interest") {
      toInt = amt; const c = p.clear_to ? d(p.clear_to) : null;
      if (c) {
        const keep = c < pd ? segs.reduce((s, [a, b, r]) => s + r * Math.max(0, daysBetween(a > c ? a : c, b < pd ? b : pd)), 0) : 0;
        const left = Math.min(due - amt, keep);  // interest after `c` stays owed; paying more than needed is kept as advance
        cut = Math.max(0, due - amt - left); due = left; discount += cut;
        if (months && cut) put(months, pd, -cut);
        if (c > pd && (!free || c >= free)) { free = c; freeBy = rows.length; }
        clearMax = clearMax && clearMax > c ? clearMax : c;
      } else due -= amt;
      paidInt += amt;
    } else if (p.kind === "repayment") {
      toInt = Math.min(amt, Math.max(due, 0)); due -= toInt; paidInt += toInt; toPrin = amt - toInt;
      if (toPrin > principal) { extra += toPrin - principal; toPrin = principal; }
      principal -= toPrin; paidPrin += toPrin;
    } else if (p.kind === "topup") { principal += amt; lent += amt; }
    if (p.kind === "interest" || p.kind === "repayment") { lastPayment = pd; carried = Math.min(carried, Math.max(due, 0)); }  // the newest interest is paid first
    rowCut.push(cut);
    rows.push(Object.assign({}, p, {to_interest: r2(toInt), to_principal: r2(toPrin), discount: 0, principal_after: r2(principal), interest_due_after: r2(due)}));
  }
  run(end);
  rows.forEach((r, i) => { r.discount = r2(rowCut[i]); });  // what each payment let go, including days it settled ahead (up to asof)
  // The date interest is clear up to: the day by which the interest earned equals what was paid or let go.
  const plus = (s, n) => { const x = new Date(s + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const settled = paidInt + discount; let earned = 0, clearOn = start, all = true;
  for (const [a, b, r] of segs) {
    const part = r * daysBetween(a, b);
    if (earned + part <= settled + 0.005) { earned += part; clearOn = b; continue; }
    clearOn = r > 0 ? plus(a, Math.trunc((settled - earned + 0.005) / r)) : a; all = false; break;
  }
  if (all) { const daily = (principal + carried) * dr; if (daily > 0 && settled - earned > 0.005) clearOn = plus(end, Math.trunc((settled - earned + 0.005) / daily)); }
  if (clearMax && clearMax > clearOn) clearOn = clearMax;
  const ref = lastPayment || start, since = daysBetween(ref, asof);
  const summary = {
    lent: r2(lent), outstanding: r2(principal), interest_accrued: r2(accrued - discount), interest_paid: r2(paidInt),
    principal_repaid: r2(paidPrin), interest_due: r2(due), total_due: r2(principal + Math.max(due, 0)),
    advance_interest: due < 0 ? r2(-due) : 0, overpaid: r2(extra), received: r2(paidInt + paidPrin + extra),
    monthly_interest: r2((principal + carried) * dr * 365 / 12), last_payment: lastPayment,
    days_since_payment: since, days_unpaid: Math.max(0, daysBetween(clearOn, minD(asof, end))),  // since interest is clear up to (0 while clear)
    interest_discount: r2(discount), interest_clear_to: clearOn, settled: principal < 0.5 && due < 0.5,
    yearly_rate: r2(+loan.rate * (loan.rate_unit === "month" ? 12 : 1)),
    interest_method: step ? loan.interest_type : "simple", carried: r2(carried),
  };
  return {summary, rows};
}

/** Interest a loan earned in each month (received or not), after discounts. */
function loanMonths(loan, payments, asof) { const months = {}; loanLedger(loan, payments, asof, null, months); return tidy(months); }

// ------------------------------------------------------------------ money taken from an investment
const byEntry = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 :
  (a.entered_at || "") < (b.entered_at || "") ? -1 : (a.entered_at || "") > (b.entered_at || "") ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Interest the deposit itself gives on an amount from a to b (at the rate it has now). */
function depositInterest(inv, amount, start, a, b) {
  const stop = inv.status === "closed" ? inv.closed_date : inv.matured ? inv.matures_on : null;
  if (stop) b = minD(b, d(stop));
  if (b <= a) return 0;
  const rate = inv.rate_now, comp = inv.compounding;
  if (inv.payout === "payout" || perYear(comp) === 0) return amount * rate / 100 * daysBetween(a, b) / 365;
  return amount * (growth(rate, start, b, comp) / growth(rate, start, a, comp) - 1);
}
/** Replay money taken from a deposit. Each payback covers the interest first, then the amount taken. One marked
 *  "all" settles it with the amount the bank really took: whatever is above the amount taken counts as interest. */
function takingLedger(taking, paybacks, asof, inv = null) {
  const start = d(taking.date), rate = +taking.rate, comp = taking.compounding || "yearly", step = perYear(comp, 1) === 0 ? 0 : periodOf(comp) || 12;
  let principal = +taking.amount, due = 0, accrued = 0, paidInt = 0, paidPrin = 0, fdEarned = 0, extra = 0, cursor = start, done = null, period = 1, carried = 0;
  const months = {}, paidMonths = {}, rows = [];
  const earn = until => { for (const b of monthsBetween(cursor, until)) {
    const add = (principal + carried) * rate / 100 * daysBetween(cursor, b) / 365; due += add; accrued += add; put(months, cursor, add); cursor = b; } };
  const run = to => {
    if (to <= cursor) return;
    if (inv && principal > 0) fdEarned += depositInterest(inv, principal, start, cursor, to);
    while (step && addMonths(start, step * period) < to) { earn(addMonths(start, step * period)); carried = Math.max(due, 0); period++; }
    earn(to);
  };
  for (const p of [...paybacks].sort(byEntry)) {
    const pd = d(p.date);
    if (pd > asof) continue;
    run(pd);
    const amt = +p.amount;
    let toInt = Math.min(amt, due), toPrin = Math.min(amt - toInt, principal), over = amt - toInt - toPrin;
    if (p.mode === "all") {
      toPrin = Math.min(amt, principal); toInt = amt - toPrin;
      put(months, pd, toInt - due); accrued += toInt - due;  // the bank's own figure replaces the calculated one
      over = principal = due = carried = 0;
    } else {
      principal -= toPrin; due -= toInt;
      if (principal + due < 0.5) principal = due = 0;
      carried = Math.min(carried, Math.max(due, 0));
    }
    extra += over; paidInt += toInt; paidPrin += toPrin; put(paidMonths, pd, toInt);
    done = principal + due === 0 ? pd : null;
    rows.push(Object.assign({}, p, {to_interest: r2(toInt), to_principal: r2(toPrin), principal_after: r2(principal), interest_due_after: r2(due)}));
  }
  run(asof);
  return {rows, summary: {
    outstanding: r2(principal), interest_due: r2(due), total_due: r2(principal + due), interest_accrued: r2(accrued), interest_paid: r2(paidInt),
    repaid: r2(paidPrin), paid: r2(paidInt + paidPrin + extra), overpaid: r2(extra), settled: principal + due === 0, settled_on: done,
    fd_earned: r2(fdEarned), net_cost: r2(accrued - fdEarned), days: Math.max(0, daysBetween(start, done || asof)),
    by_month: tidy(months), paid_by_month: tidy(paidMonths), carried: r2(carried)}};
}
/** Investments, loans, money taken and links, each with its figures and what it is connected to. */
function connect(invs, loans, takings, paybacks, links, asof) {
  const byInv = {}, byLoan = {}, backs = {}, byTake = {}, out = [], joined = [];
  invs.forEach(i => { byInv[i.id] = Object.assign(i, {owed: 0, taken_open: 0, taken_count: 0, taken_rates: [], taken_types: []}); });
  loans.forEach(x => { byLoan[x.id] = Object.assign(x, {linked: 0, bank_interest: 0, bank_paid: 0, link_count: 0}); });
  paybacks.forEach(p => (backs[p.taking_id] = backs[p.taking_id] || []).push(p));
  for (const row of takings) {
    const inv = byInv[row.inv_id];
    if (!inv || d(row.date) > asof) continue;
    const {summary, rows} = takingLedger(row, backs[row.id] || [], asof, inv);
    const t = Object.assign({}, row, summary, {paybacks: rows, inv_name: inv.name, institution: inv.institution, fd_number: inv.fd_number_now,
      owner: inv.owner, private: inv.private, linked: 0});
    inv.owed = r2(inv.owed + t.total_due); inv.taken_count++; if (!t.settled) inv.taken_open++;
    inv.taken_rates = [...new Set([...inv.taken_rates, +t.rate])].sort((a, b) => a - b);
    inv.taken_types = [...new Set([...inv.taken_types, t.compounding || "yearly"])].sort();
    out.push(t); byTake[t.id] = t;
  }
  for (const row of links) {
    const t = byTake[row.taking_id], x = byLoan[row.loan_id];
    if (!t || !x) continue;
    const a = Math.min(1, row.amount / t.amount), b = x.lent ? Math.min(1, row.amount / x.lent) : 0;
    const k = Object.assign({}, row, {borrower: x.borrower, loan_status: x.status, loan_rate: x.yearly_rate, rate: t.rate, inv_name: t.inv_name,
      institution: t.institution, fd_number: t.fd_number, bank_interest: r2(t.interest_accrued * a), bank_paid: r2(t.interest_paid * a),
      lend_interest: r2(x.interest_accrued * b), lend_received: r2(x.interest_paid * b)});
    k.profit = r2(k.lend_interest - k.bank_interest); k.profit_received = r2(k.lend_received - k.bank_paid);
    t.linked = r2(t.linked + k.amount); x.linked = r2(x.linked + k.amount); x.link_count++;
    x.bank_interest = r2(x.bank_interest + k.bank_interest); x.bank_paid = r2(x.bank_paid + k.bank_paid);
    joined.push(k);
  }
  out.forEach(t => { t.unlinked = r2(Math.max(0, t.amount - t.linked)); });
  loans.forEach(x => { x.profit = r2(x.interest_accrued - x.bank_interest); x.profit_received = r2(x.interest_paid - x.bank_paid); });
  out.sort((a, b) => byEntry(b, a));
  return {asof, investments: invs, loans, takings: out, links: joined};
}

// ------------------------------------------------------------------ store (local copy, works offline)
class Store {
  constructor(state = null, persist = null) {
    this.data = state && state.data ? state.data : {};
    Object.keys(TABLES).forEach(t => { if (!this.data[t]) this.data[t] = {}; });  // a copy saved by an older version has fewer lists
    this.cfg = state && state.cfg ? state.cfg : {};
    this.persistFn = persist;
    this.actor = () => this.cfg.my_name || "Me";
  }
  async save() { if (this.persistFn) await this.persistFn({data: this.data, cfg: this.cfg}); }
  rows(table) { return Object.values(this.data[table]); }

  _localEdit(table, id, values) {
    const t = this.data[table], ex = t[id];
    const meta = {updated_by: this.actor(), updated_at: nowUtc(), dirty: 1};
    if (ex) { Object.assign(ex, values, meta); ex.local_rev = (ex.local_rev || 0) + 1; }
    else t[id] = Object.assign({id, version: 0, deleted: 0}, values, meta, {created_by: this.actor(), local_rev: 1});
    return !!ex;
  }
  _ownerPrivate(table, id, data, out) {
    const ex = id ? this.data[table][id] : null;
    if ("owner" in data || !ex) out.owner = str(data.owner) || this.actor();
    if ("private" in data || !ex) out.private = flag(data.private);
    return out;
  }

  saveInvestment(data) {
    const id = data.id || newId(), old = this.data.investments[id], blank = v => v === null || v === undefined || v === "";
    const inv = {
      kind: INV_KINDS.includes(data.kind) ? data.kind : "FD", name: str(data.name), institution: str(data.institution), holder: str(data.holder),
      principal: num(data.principal, "Amount", 1, 1e11), rate: num(data.rate, "Interest rate", 0, 100),
      compounding: perYear(data.compounding, -1) >= 0 ? data.compounding : "yearly", payout: data.payout === "payout" ? "payout" : "cumulative",
      start_date: d(data.start_date, "Start date"), maturity_date: data.maturity_date ? d(data.maturity_date, "Maturity date") : null,
      tags: tags(data.tags), notes: str(data.notes), status: data.status === "closed" ? "closed" : "active",
      closed_date: data.closed_date ? d(data.closed_date, "Closed date") : null,
      closed_amount: data.closed_amount !== undefined && data.closed_amount !== null && data.closed_amount !== "" ? num(data.closed_amount, "Amount received", 0, 1e11) : null,
    };
    if (!inv.name) inv.name = `${inv.kind} ${inv.institution}`.trim();
    if (inv.maturity_date && inv.maturity_date < inv.start_date) throw new ValidationError("Maturity date must be after the start date");
    if (inv.status === "active") inv.closed_date = inv.closed_amount = null;
    // Newer fields are only changed when the caller sends them.
    if ("fd_number" in data || !old) inv.fd_number = str(data.fd_number).slice(0, 60);
    if ("renewals" in data) inv.renewals = typeof data.renewals === "string" ? data.renewals : null;  // a restored backup
    if ("renew_count" in data) inv.renew_count = blank(data.renew_count) ? null : Math.trunc(num(data.renew_count, "Renewals", 0, 1200));
    if ("take_rate" in data) inv.take_rate = blank(data.take_rate) ? TAKE_RATE : num(data.take_rate, "Rate for money taken", 0, 100);
    if ("take_compounding" in data) inv.take_compounding = perYear(data.take_compounding, -1) >= 0 ? data.take_compounding : "yearly";
    if ("auto_renew" in data) inv.auto_renew = ["yes", "no", "ask"].includes(data.auto_renew) ? data.auto_renew : null;
    else if (!old) inv.auto_renew = inv.maturity_date && inv.maturity_date <= todayIso() ? "ask" : "yes";  // already matured: ask once
    if (old && old.auto_renew === "yes" && "auto_renew" in inv && inv.auto_renew !== "yes" && !("renew_count" in data))
      inv.renew_count = renewalsDone(Object.assign({}, old, inv, {auto_renew: "yes"}));  // the renewals that already happened stay
    this._ownerPrivate("investments", data.id, data, inv);
    this._localEdit("investments", id, inv);
    // The bank's rate or compounding was changed on the deposit: money already taken from it is worked out again with it.
    const apply = Array.isArray(data.take_apply) ? data.take_apply : [], now = {};
    if (apply.includes("rate") && "take_rate" in inv) now.rate = inv.take_rate;
    if (apply.includes("compounding") && "take_compounding" in inv) now.compounding = inv.take_compounding;
    this._live("takings").filter(t => t.inv_id === id).forEach(t => {
      const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => t[k] !== v));
      if (Object.keys(changed).length) this._localEdit("takings", t.id, changed); });
    return id;
  }
  getInvestment(id) {
    const i = this.data.investments[id];
    if (!i || i.deleted) throw new ValidationError("Investment not found");
    return Object.assign({}, i);
  }
  /** Answer for a matured deposit: was it renewed (and keeps renewing), or did it stop? */
  setRenew(id, renew) {
    const inv = this.getInvestment(id);
    this._localEdit("investments", id, renew ? {auto_renew: "yes"} : {auto_renew: "no", renew_count: renewalsDone(inv)});
  }
  /** Correct one renewal: what the bank really used. Empty boxes go back to the calculated figures. */
  saveRenewal(data) {
    const inv = this.getInvestment(data.id), n = Math.trunc(num(data.n, "Renewal", 1, 1200)), blank = k => data[k] === null || data[k] === undefined || data[k] === "";
    if (n > renewalsDone(inv)) throw new ValidationError("That renewal has not happened yet");
    const fix = {}, fixes = fixesOf(inv), out = {};
    if (!blank("amount")) { fix.amount = num(data.amount, "Amount renewed", 1, 1e11); if (flag(data.moved)) fix.moved = 1; }
    if (!blank("rate")) fix.rate = num(data.rate, "Interest rate", 0, 100);
    if (!blank("fd_number")) fix.fd_number = str(data.fd_number).slice(0, 60);
    delete fixes[n];
    if (Object.keys(fix).length) fixes[n] = fix;
    Object.keys(fixes).sort((a, b) => a - b).forEach(k => { out[k] = fixes[k]; });
    this._localEdit("investments", inv.id, {renewals: Object.keys(out).length ? JSON.stringify(out) : ""});
  }
  /** Every investment, with what is still owed to the bank for money taken from it. */
  listInvestments(asof = todayIso()) { return this.connections(asof).investments; }
  _live(table, f = () => true) {
    return this.rows(table).filter(r => !r.deleted && f(r)).sort((a, b) => ((a.entered_at || "") < (b.entered_at || "") ? -1 : (a.entered_at || "") > (b.entered_at || "") ? 1 : a.id < b.id ? -1 : 1));
  }
  _invViews(asof) {
    return this.rows("investments").filter(r => !r.deleted).map(r => investmentView(r, asof))
      .sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : 0));
  }
  connections(asof = todayIso()) {
    return connect(this._invViews(asof), this._loanViews(asof), this._live("takings"), this._live("paybacks"), this._live("links"), asof);
  }
  /** Everything the Summary page needs: connections() plus interest by month. */
  summary(asof = todayIso()) {
    const res = this.connections(asof), pays = {};
    this._live("payments").forEach(p => (pays[p.loan_id] = pays[p.loan_id] || []).push(p));
    res.investments.forEach(i => { const m = investmentMonths(i, asof); i.by_month = m.earned; i.got_by_month = m.got; });
    res.loans.forEach(x => { x.by_month = loanMonths(x, pays[x.id] || [], asof); });
    return res;
  }
  getTaking(id) {
    const t = this.data.takings[id];
    if (!t || t.deleted) throw new ValidationError("That entry was not found");
    return Object.assign({}, t);
  }
  /** Take money from an investment (or correct an entry). */
  saveTaking(data, check = true) {
    const id = data.id || newId(), old = this.data.takings[id], inv = this.getInvestment(old && check ? old.inv_id : data.inv_id);
    const view = investmentView(inv, todayIso()), blank = data.rate === null || data.rate === undefined || data.rate === "";
    const row = {inv_id: inv.id, date: d(data.date, "Date"), amount: num(data.amount, "Amount", 1, 1e11),
      rate: blank ? view.take_rate_now : num(data.rate, "Interest rate", 0, 100),
      compounding: perYear(data.compounding, -1) >= 0 ? data.compounding : view.take_compounding_now,
      due_date: data.due_date ? d(data.due_date, "Expected return date") : null, note: str(data.note), tags: tags(data.tags),
      entered_at: (old && old.entered_at) || data.entered_at || nowUtc()};
    if (check) {
      const backs = t => this._live("paybacks", p => p.taking_id === t);
      if (row.date > todayIso()) throw new ValidationError("The date can't be in the future");
      if (row.date < inv.start_date) throw new ValidationError("That is before the investment started");
      if (inv.status === "closed" && inv.closed_date && row.date > inv.closed_date) throw new ValidationError("This investment was already closed on that date");
      if (row.due_date && row.due_date < row.date) throw new ValidationError("Expected return date must be after the date you took the money");
      if (backs(id).some(p => p.date < row.date)) throw new ValidationError("Some of it was already paid back before that date");
      const linked = this._live("links", k => k.taking_id === id).reduce((a, k) => a + k.amount, 0);
      if (linked > row.amount + 0.5) throw new ValidationError(`${rs(linked)} of it is linked to lending. Change the links first.`);
      const others = this._live("takings", t => t.inv_id === inv.id && t.id !== id && t.date <= row.date)
        .reduce((a, t) => a + takingLedger(t, backs(t.id), row.date).summary.total_due, 0);
      const worth = investmentView(Object.assign({}, inv, {status: "active"}), row.date).value_today;
      if (row.amount + others > worth + 1)
        throw new ValidationError(`This investment was worth ${rs(worth)} on that date${others ? ` and ${rs(others)} was already taken` : ""}. You can't take more than that.`);
    }
    this._localEdit("takings", id, row);
    return id;
  }
  /** Pay money back to the bank. mode "all" settles it; "part" leaves the rest running. */
  savePayback(data, check = true) {
    const t = this.getTaking(data.taking_id), id = data.id || newId(), old = this.data.paybacks[id];
    const row = {taking_id: t.id, inv_id: t.inv_id, date: d(data.date, "Date"), amount: num(data.amount, "Amount", 0.01, 1e11),
      mode: data.mode === "all" ? "all" : "part", note: str(data.note), entered_at: (old && old.entered_at) || data.entered_at || nowUtc()};
    if (check) {
      if (row.date > todayIso()) throw new ValidationError("The date can't be in the future");
      if (row.date < t.date) throw new ValidationError("That is before the money was taken");
      const rest = this._live("paybacks", p => p.taking_id === t.id && p.id !== id);
      if (rest.some(p => p.mode === "all")) throw new ValidationError("This is already paid back in full");
      if (row.mode === "all" && rest.some(p => p.date > row.date)) throw new ValidationError("There is a later payment. Delete it first, or choose a later date.");
      const now = takingLedger(t, rest, row.date).summary;
      if (!now.total_due) throw new ValidationError("Nothing was owed on that date");
      if (row.mode === "all" && row.amount < now.outstanding - 1)
        throw new ValidationError(`${rs(now.outstanding)} of the money taken is still out. Choose “Part of it” to pay back less.`);
      if (row.mode === "part" && row.amount > now.total_due + 1)
        throw new ValidationError(`Only ${rs(now.total_due)} was owed on that date. If the bank took more, choose “Everything”.`);
    }
    this._localEdit("paybacks", id, row);
    return id;
  }
  /** Say that money taken from an investment was lent to someone: `amount` of it went into that loan. */
  saveLink(data, check = true) {
    const t = this.getTaking(data.taking_id), loan = this.getLoan(data.loan_id), live = this._live("links");
    const same = live.find(k => k.taking_id === t.id && k.loan_id === loan.id), id = data.id || (same ? same.id : newId()), old = this.data.links[id];
    const amount = num(data.amount, "Amount", 1, 1e11), sum = f => live.filter(k => k.id !== id && f(k)).reduce((a, k) => a + k.amount, 0);
    if (check) {
      const used = sum(k => k.taking_id === t.id), other = sum(k => k.loan_id === loan.id);
      if (used + amount > t.amount + 0.5) throw new ValidationError(`Only ${rs(Math.max(0, t.amount - used))} of the money taken is not linked yet`);
      const lent = loanLedger(loan, this.paymentsFor(loan.id), todayIso()).summary.lent;
      if (other + amount > lent + 0.5) throw new ValidationError(`Only ${rs(Math.max(0, lent - other))} of this loan is not linked yet`);
    }
    this._localEdit("links", id, {taking_id: t.id, inv_id: t.inv_id, loan_id: loan.id, amount, entered_at: (old && old.entered_at) || data.entered_at || nowUtc()});
    return id;
  }
  /** Archive money taken (with its paybacks and links), one payback, or one link. */
  deleteEntry(table, id) {
    if (!["takings", "paybacks", "links"].includes(table)) throw new ValidationError("bad table");
    if (table === "takings") { this._archive("paybacks", "taking_id", id); this._archive("links", "taking_id", id); }
    this._archive(table, "id", id);
  }
  _archive(table, col, value) { this.rows(table).filter(r => r[col] === value && !r.deleted).forEach(r => this._localEdit(table, r.id, {deleted: 1})); }

  saveLoan(data) {
    const id = data.id || newId();
    const loan = {
      borrower: str(data.borrower), middleman: str(data.middleman), principal: num(data.principal, "Amount lent", 1, 1e11),
      rate: num(data.rate, "Interest rate", 0, 100), rate_unit: rateUnit(data.rate_unit, (this.data.loans[data.id] || {}).rate_unit),
      start_date: d(data.start_date, "Date lent"), due_date: data.due_date ? d(data.due_date, "Due date") : null,
      tags: tags(data.tags), notes: str(data.notes),
    };
    if ("interest_type" in data) loan.interest_type = interestType(data.interest_type, (this.data.loans[data.id] || {}).interest_type);
    if (!loan.borrower) throw new ValidationError("Enter who the money was given to");
    if (!this.data.loans[id]) Object.assign(loan, {status: "open", closed_date: null, close_note: ""});
    this._ownerPrivate("loans", data.id, data, loan);
    this._localEdit("loans", id, loan);
    return id;
  }
  getLoan(id) {
    const l = this.data.loans[id];
    if (!l || l.deleted) throw new ValidationError("Loan not found");
    return Object.assign({}, l);
  }
  paymentsFor(loanId) { return this.rows("payments").filter(p => p.loan_id === loanId && !p.deleted).map(p => Object.assign({}, p)); }
  addPayment(data) {
    const loan = this.getLoan(data.loan_id);
    if (!PAY_KINDS.includes(data.kind)) throw new ValidationError("Choose interest, repayment or lend more");
    const pd = d(data.date, "Payment date");
    if (pd < d(loan.start_date)) throw new ValidationError("Payment date is before the money was lent");
    const id = data.id || newId(), old = this.data.payments[id];
    const row = {loan_id: loan.id, date: pd, amount: num(data.amount, "Amount", 0.01, 1e11), kind: data.kind,
      note: str(data.note), entered_at: (old && old.entered_at) || data.entered_at || nowUtc()};
    if ("clear_to" in data) {  // an app or file that doesn't know it leaves it as it is
      row.clear_to = clearTo(data.kind === "interest" ? data.clear_to : null, old && old.clear_to);
      if (row.clear_to && row.clear_to < d(loan.start_date)) throw new ValidationError("Interest clear up to: that is before the money was lent");
      if (row.clear_to && daysBetween(pd, row.clear_to) > 3660) throw new ValidationError("Interest clear up to: at most 10 years after the payment");
    }
    this._localEdit("payments", id, row);
    return id;
  }
  /** What a payment would do, without saving it: interest owed just before it, the discount, what is owed after. */
  previewPayment(data) {
    const loan = this.getLoan(data.loan_id), pid = data.id || "__preview__", old = this.data.payments[pid];
    const p = {id: pid, loan_id: loan.id, date: d(data.date, "Payment date"), amount: num(data.amount || 0, "Amount", 0, 1e11),
      kind: PAY_KINDS.includes(data.kind) ? data.kind : "interest", clear_to: clearTo(data.clear_to, null), entered_at: (old && old.entered_at) || "9999"};
    const rest = this.paymentsFor(loan.id).filter(x => x.id !== pid), on = p.clear_to && p.clear_to > p.date ? p.clear_to : p.date;
    const row = day => loanLedger(Object.assign({}, loan, {status: "open"}), [...rest, p], day).rows.find(x => x.id === pid);
    const r = row(p.date), later = row(on);  // on the day paid; and once the days it settles ahead have passed
    return {due_before: r2(r.interest_due_after + r.to_interest + r.discount), discount: later.discount, due_after: r.interest_due_after};
  }
  /** Close or withdraw a deposit. With pay_back, LD/AD loans still owed on it are paid back from it that day. */
  closeInvestment(data) {
    const inv = this.getInvestment(data.id), day = d(data.closed_date, "Closed on");
    if (day < inv.start_date) throw new ValidationError("That is before the investment started");
    if (day > todayIso()) throw new ValidationError("The date can't be in the future");
    const blank = v => v === null || v === undefined || v === "";
    const row = {status: "closed", closed_date: day, closed_amount: blank(data.closed_amount) ? null : num(data.closed_amount, "Amount received", 0, 1e11)};
    if (data.pay_back && data.pay_back !== "0") this._live("takings").filter(t => t.inv_id === inv.id).forEach(t => {
      const backs = this._live("paybacks").filter(b => b.taking_id === t.id);
      if (t.date > day || backs.some(b => b.mode === "all")) return;
      const s = takingLedger(t, backs, day).summary;
      if (!s.settled && s.total_due >= 0.01) this._localEdit("paybacks", newId(), {taking_id: t.id, inv_id: inv.id, date: day, amount: s.total_due, mode: "all",
        note: "Paid from the closed FD", entered_at: nowUtc()});
    });
    this._localEdit("investments", inv.id, row);
  }
  reopenInvestment(id) { this.getInvestment(id); this._localEdit("investments", id, {status: "active", closed_date: null, closed_amount: null}); }
  deletePayment(id) { if (this.data.payments[id]) this._localEdit("payments", id, {deleted: 1}); }
  closeLoan(id, closedDate, note = "", force = false) {
    const loan = this.getLoan(id), cd = d(closedDate, "Close date");
    const {summary} = loanLedger(Object.assign({}, loan, {status: "open"}), this.paymentsFor(id), cd);
    if (!summary.settled && !force) {
      const f = x => x.toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
      throw new ValidationError(`Still owed on ${dmy(cd)}: principal ₹${f(summary.outstanding)} + interest ₹${f(Math.max(summary.interest_due, 0))}. ` +
        "Record the final repayment first, or close anyway as settled/waived.");
    }
    this._localEdit("loans", id, {status: "closed", closed_date: cd, close_note: note});
  }
  reopenLoan(id) { this.getLoan(id); this._localEdit("loans", id, {status: "open", closed_date: null, close_note: ""}); }
  deleteRow(table, id) {
    if (!["investments", "loans"].includes(table)) throw new ValidationError("bad table");
    if (table === "loans") { this._archive("payments", "loan_id", id); this._archive("links", "loan_id", id); }
    else ["links", "paybacks", "takings"].forEach(t => this._archive(t, "inv_id", id));
    if (this.data[table][id]) this._localEdit(table, id, {deleted: 1});
  }
  /** Every loan, with the bank's interest on money taken from investments for it. */
  listLoans(asof = todayIso()) { return this.connections(asof).loans; }
  _loanViews(asof) {
    const pays = {};
    this.rows("payments").filter(p => !p.deleted).forEach(p => (pays[p.loan_id] = pays[p.loan_id] || []).push(p));
    return this.rows("loans").filter(l => !l.deleted).map(row => {
      const loan = Object.assign({}, row), {summary, rows} = loanLedger(loan, pays[loan.id] || [], asof);
      Object.assign(loan, summary, {payment_count: (pays[loan.id] || []).length});
      const ibm = {};
      rows.forEach(p => { if (p.to_interest > 0) { const k = p.date.slice(0, 7); ibm[k] = r2((ibm[k] || 0) + p.to_interest); } });
      loan.interest_by_month = ibm;
      return loan;
    }).sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : 0));
  }
  loanDetail(id, asof = todayIso()) {
    const {rows} = loanLedger(this.getLoan(id), this.paymentsFor(id), asof), c = this.connections(asof);
    return {loan: c.loans.find(x => x.id === id), payments: rows, links: c.links.filter(k => k.loan_id === id), can_link: c.takings.some(t => t.unlinked > 0.5)};
  }

  // ---- family sync bookkeeping (mirrors finance_core.py)
  pendingChanges() {
    const out = [];
    for (const [table, fields] of Object.entries(TABLES)) {
      this.rows(table).filter(r => r.dirty).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).forEach(r => {
        const data = {}; fields.forEach(f => {
          const v = r[f] === undefined ? null : r[f];
          if (v !== null || !OPTIONAL_FIELDS.includes(f)) data[f] = v; });
        out.push({table, id: r.id, base_version: r.version || 0, local_rev: r.local_rev || 0, deleted: r.deleted ? 1 : 0, private: r.private || 0, data});
      });
    }
    return out;
  }
  pendingCount() { return Object.keys(TABLES).reduce((n, t) => n + this.rows(t).filter(r => r.dirty).length, 0); }
  markPushed(table, id, version, updatedAt, localRev) {
    const r = this.data[table][id];
    if (!r) return;
    r.version = version; r.updated_at = updatedAt;
    r.dirty = (r.local_rev || 0) === localRev ? 0 : 1;  // edited again while uploading: keep queued
  }
  applyRemote(table, rec, force = false) {
    const fields = TABLES[table], ex = this.data[table][rec.id];
    if (ex && ex.dirty && !force) return false;
    const data = rec.data || {}, vals = {};
    fields.forEach(f => { if (f in data) vals[f] = data[f]; });
    if (fields.includes("private")) vals.private = rec.visible_to ? 1 : 0;
    Object.assign(vals, {id: rec.id, version: parseInt(rec.version || 0, 10), deleted: rec.deleted ? 1 : 0, created_by: rec.created_by || "",
      updated_by: rec.updated_by || "", updated_at: rec.updated_at || "", dirty: 0});
    const defaults = {principal: 0, rate: 0, start_date: "1970-01-01", name: "", borrower: "", amount: 0, date: "1970-01-01", kind: "interest", loan_id: "",
      inv_id: "", taking_id: "", mode: "part", compounding: "yearly"};
    Object.entries(defaults).forEach(([f, v]) => { if (fields.includes(f) && (vals[f] === null || vals[f] === undefined) && !(ex && ex[f] !== undefined && !(f in data))) vals[f] = v; });
    if (ex) Object.assign(ex, vals); else this.data[table][rec.id] = Object.assign({local_rev: 0}, vals);
    return true;
  }
  removeLocal(table, ids) {
    ids.forEach(id => {
      delete this.data[table][id];
      const drop = (t, col) => this.rows(t).filter(r => r[col] === id).forEach(r => delete this.data[t][r.id]);
      if (table === "loans") { drop("payments", "loan_id"); drop("links", "loan_id"); }
      if (table === "investments") ["takings", "paybacks", "links"].forEach(t => drop(t, "inv_id"));
    });
  }

  // ---- backup (same file format as the desktop "Backup" button)
  backup() {
    const strip = r => { const o = Object.assign({}, r); delete o.dirty; delete o.local_rev; return o; };
    return {app: "Expense Tracker", kind: "finance-backup", version: 3, exported_at: new Date().toISOString().slice(0, 19),
      investments: this.rows("investments").filter(r => !r.deleted).map(strip),
      loans: this.rows("loans").filter(r => !r.deleted).map(strip),
      loan_payments: this.rows("payments").filter(r => !r.deleted).sort((a, b) => ((a.entered_at || "") < (b.entered_at || "") ? -1 : 1)).map(strip),
      takings: this._live("takings").map(strip), paybacks: this._live("paybacks").map(strip), links: this._live("links").map(strip)};
  }
  restore(data, mode = "merge") {
    if (!data || typeof data !== "object" || data.kind !== "finance-backup") throw new ValidationError("This file is not a Money Manager investments/lending backup");
    const snapshot = JSON.stringify(this.data), counts = {};
    try {
      if (mode === "replace") ["investments", "loans"].forEach(t => this.rows(t).filter(r => !r.deleted).forEach(r => this.deleteRow(t, r.id)));
      counts.investments = (data.investments || []).map(i => {
        // an older backup: keep its figures as they were, and ask about matured ones
        const id = this.saveInvestment(Object.assign(this.data.investments[i.id] ? {} : {auto_renew: null}, i)); this.data.investments[id].deleted = 0; return id; }).length;
      counts.loans = (data.loans || []).map(l => {
        const id = this.saveLoan(Object.assign({}, l)); this.data.loans[id].deleted = 0;
        if (l.status === "closed") this._localEdit("loans", id, {status: "closed", closed_date: l.closed_date, close_note: l.close_note || ""});
        return id; }).length;
      counts.loan_payments = (data.loan_payments || []).map(p => { const id = this.addPayment(Object.assign({}, p)); this.data.payments[id].deleted = 0; return id; }).length;
      for (const [t, save] of [["takings", "saveTaking"], ["paybacks", "savePayback"], ["links", "saveLink"]])
        counts[t] = (data[t] || []).map(r => { const id = this[save](Object.assign({}, r), false); this.data[t][id].deleted = 0; return id; }).length;
    } catch (e) { this.data = JSON.parse(snapshot); throw e; }  // all or nothing
    return counts;
  }
}

// ------------------------------------------------------------------ family sync (mirrors family_sync.py)
const ALLOWED = ["https://script.google.com/macros/s/", "https://script.google.com/a/macros/"];
const settings = {allowAnyUrl: false};  // tests only
function checkUrl(url) {
  url = str(url);
  if (settings.allowAnyUrl) return url;
  if (!ALLOWED.some(p => url.startsWith(p)) || !(url.endsWith("/exec") || url.endsWith("/dev")))
    throw new FamilyError("Paste the Web app URL from Apps Script → Deploy (it starts with https://script.google.com/macros/s/ and ends with /exec).", "bad_url");
  return url;
}
function makeClient(url, token, fetchImpl, label = "family sheet") {
  url = checkUrl(url); token = str(token);
  const f = fetchImpl || ((...a) => fetch(...a)), Label = label[0].toUpperCase() + label.slice(1);
  return async function call(action, payload = {}) {
    let res;
    try {
      // text/plain keeps this a "simple" request (no CORS preflight), which Apps Script supports.
      res = await f(url, {method: "POST", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(Object.assign({}, payload, {action, token})), redirect: "follow"});
    } catch (e) { throw new FamilyError(`Can't reach the ${label}. Your changes are kept on this phone and will upload later.`, "offline"); }
    if (!res.ok) throw new FamilyError(`${Label} returned HTTP ${res.status}. Check the web app is deployed with access 'Anyone'.`, "http");
    let j;
    try { j = await res.json(); } catch (e) {
      throw new FamilyError("The address answered, but not like the Money Manager script. Check you copied the Web app URL and that access is 'Anyone'.", "bad_reply");
    }
    if (!j.ok) throw new FamilyError(j.error || `${Label} error`, j.code || "error");
    return j;
  };
}
function labelOf(table, data) {
  if (table === "investments") return `${data.name || data.kind}${data.institution ? ` (${data.institution})` : ""}`;
  if (table === "loans") return `Loan to ${data.borrower}`;
  if (table === "takings") return `₹${data.amount} taken on ${dmy(data.date)}`;
  if (table === "paybacks") return `₹${data.amount} paid back on ${dmy(data.date)}`;
  if (table === "links") return `₹${data.amount} linked to lending`;
  return `${data.kind} ₹${data.amount} on ${dmy(data.date)}`;
}
async function sync(store, call, batch = 150) {
  const report = {pushed: 0, pulled: 0, removed: 0, conflicts: [], errors: []};
  const pending = store.pendingChanges();
  for (let i = 0; i < pending.length; i += batch) {
    const chunk = pending.slice(i, i + batch);
    const res = await call("push", {changes: chunk.map(c => ({table: c.table, id: c.id, base_version: c.base_version, deleted: c.deleted, private: c.private, data: c.data}))});
    const byKey = {}; chunk.forEach(c => { byKey[c.table + "|" + c.id] = c; });
    for (const r of res.results || []) {
      const c = byKey[r.table + "|" + r.id];
      if (!c) continue;
      if (r.status === "ok") { store.markPushed(c.table, c.id, r.version, r.updated_at, c.local_rev); report.pushed++; }
      else if (r.status === "conflict") {
        const rec = r.record; store.applyRemote(c.table, rec, true);
        report.conflicts.push(`${labelOf(c.table, c.data)}: not saved, because ${rec.updated_by || "someone"} changed it first ` +
          `(${whenText(rec.updated_at)}). Their version is shown now; redo your change if needed.`);
      } else report.errors.push(`${labelOf(c.table, c.data)}: ${r.error}`);
    }
    await store.save();
  }
  const res = await call("pull", {since: store.cfg.family_schema === SYNC_SCHEMA ? parseInt(store.cfg.family_cursor || 0, 10) : 0});
  for (const table of Object.keys(TABLES)) {
    for (const rec of (res.rows || {})[table] || []) if (store.applyRemote(table, rec)) report.pulled++;
    const ids = (res.removed || {})[table] || [];
    if (ids.length) { store.removeLocal(table, ids); report.removed += ids.length; }
  }
  report.cursor = parseInt(res.rev || store.cfg.family_cursor || 0, 10);
  report.members = res.members || [];
  store.cfg.family_cursor = report.cursor;
  // Only once the sheet's script knows the new lists; until then everything is downloaded again each time.
  if ((res.rows || {}).takings) store.cfg.family_schema = SYNC_SCHEMA;
  store.cfg.family_members = report.members;
  store.cfg.family_last_sync = new Date().toISOString();
  await store.save();
  return report;
}

// ------------------------------------------------------------------ IndexedDB persistence (phone)
function idbPersistence(dbName = "money-manager", key = "state") {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction("kv", mode), req = fn(t.objectStore("kv"));
    t.oncomplete = () => { res(req && req.result); db.close(); }; t.onerror = () => { rej(t.error); db.close(); }; }); };
  return {
    load: () => tx("readonly", s => s.get(key)),
    save: state => tx("readwrite", s => s.put(JSON.parse(JSON.stringify(state)), key)),
  };
}

// ================================================================== EXPENSES (private to this person)
// Category rules: a port of tracker_core.py (categorize). tests/exp_core_test.html checks both give the same answer.
const EXP_CATEGORIES = ["Food & dining", "Groceries", "Shopping", "Rent", "Travel", "Local transport", "Bills & subscriptions",
  "Loans & EMI", "Entertainment", "Health", "Education", "Personal care", "Courier & other",
  "Small payments to people", "Transfers to people", "Family transfers", "Card bill payments",
  "Investments", "Bank transfers", "Income", "Other"];
const NON_SPEND = ["Bank transfers", "Card bill payments", "Family transfers", "Income", "Investments", "Transfers to people"];
const RULES = [
  ["Card bill payments", /cred club|\bcred\b|dreamplug|cc ?bill ?pay|billpay|gokiwi|credit card bill/i],
  ["Investments", /equity capital|zerodha|groww|upstox|angel ?one|smallcase|mutual fund|\bsip\b|indian clearing|nse clearing|bse ltd|kuvera|paytm money|\bppf\b|\bnps\b/i],
  ["Rent", /\brent\b|house ?rent|nobroker|landlord|\bpg\b|hostel|co-?living|stanza|zolo|colive|nestaway|housing\.com/i],
  ["Loans & EMI", /^loan emi|\bemi\b|\bloan\b|bajaj finserv/i],
  ["Groceries", /instamart|blinkit|zepto|bigbasket|big basket|provision|general store|dairy|dmart|grocer|supermarket|kirana|fresh|vegetable|fruit/i],
  ["Food & dining", /swiggy|zomato|kfc|mcdonald|connaught plaza|rebel|eatsure|chaayos|dosa|cafe|thindi|canteen|restaurant|hotel|sweet|naivedyam|corner house|ice cream|compass india food|food|bakery|domino|pizza|starbucks|hospitality|biryani|\btea\b|coffee|juice/i],
  ["Shopping", /snitch|amazon|flipkart|myntra|ajio|tourister|foot ?wear|book ?stall|decathlon|nykaa|croma|reliance digital|meesho|lifestyle|zara|h&m|apparel|fashion|retail|electronics/i],
  ["Travel", /indigo|interglobe|air ?india|akasa|spicejet|redbus|irctc|makemytrip|goibibo|royal ?bison|royal ?brothers|tours|travel|oyo|airbnb|cleartrip|ixigo/i],
  ["Local transport", /rapido|roppen|\buber\b|\bola\b|bmtc|bmrcl|dmrc|\bmetro\b|ncmc|bounce|depot|fuel|petrol|\bbp\b|hpcl|iocl|indian ?oil|bharat ?petroleum|ksrtc|namma yatri|fastag|parking/i],
  ["Bills & subscriptions", /airtel|\bjio\b|vodafone|\bvi\b|bescom|electricity|broadband|recharge|netflix|spotify|apple|google ?play|youtube|prime|hotstar|insurance|\blic\b|\bgas\b|openai|chatgpt|anthropic|claude\.ai|microsoft|google one|adobe|linkedin/i],
  ["Entertainment", /pvr|inox|bookmyshow|cinema|movie|district/i],
  ["Health", /pharma|apollo|hospital|clinic|medplus|1mg|medical|diagnostic|\blabs?\b|netmeds|health/i],
  ["Education", /edutech|nttf|universit|college|school|\bbits\b|course|udemy|coursera|academy|institute|tuition/i],
  ["Personal care", /salon|saloon|scissors|barber|\bspa\b|parlour|parlor|grooming/i],
  ["Courier & other", /delhivery|bluedart|dtdc|courier|shiprocket|india post/i],
  ["Bank transfers", /^(imps|neft|rtgs|upi) to a\/c|^foreign remittance/i],
];
const matchRules = text => { for (const [c, rx] of RULES) if (rx.test(text)) return c; return null; };
function categorize(tx, overrides = {}, familyKeywords = []) {
  const payee = tx.payee || "", key = payee.toLowerCase();
  if (tx.direction === "balance") return "Other";  // a balance alert, not a payment
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key];
  if (tx.direction === "credit") return "Income";
  if (familyKeywords.some(k => k && key.includes(String(k).toLowerCase()))) return "Family transfers";
  const payeeText = payee.includes("@") && !payee.includes(" ") ? payee.split("@")[0] : payee;
  let cat = matchRules(payeeText);
  if (!cat) { const local = (tx.vpa || "").split("@")[0]; cat = local && local !== payeeText ? matchRules(local) : null; }
  if (cat) return cat;
  if (/^(HDFC A\/c|HDFC RuPay|YES CC)/.test(tx.instrument || "")) return tx.amount <= 500 ? "Small payments to people" : "Transfers to people";
  return "Other";
}
const EXP_DEFAULTS = {senders: ["alerts@hdfcbank.bank.in", "alerts@hdfcbank.net", "alerts@yes.bank.in"], since_days: 365, family_keywords: [], large_threshold: 10000};

// 2: transactions carry received_at and stated_bal; 3: and the email's Message-ID (to show it again).
// 4: everything once more, to pick up any change an older script version skipped.
// An app with a lower number downloads them all again, once.
const TX_FIELDS = 4;
const MSG_ID = /^<[^<>"\s\\]{1,250}>$/;
/** Link that opens one email in Gmail (search by its Message-ID), or "". */
const gmailLink = mid => MSG_ID.test(String(mid || "")) ? "https://mail.google.com/mail/u/0/#search/" + encodeURIComponent("rfc822msgid:" + String(mid).slice(1, -1)) : "";

// Accounts and their virtual balance: a port of account_book() in tracker_core.py (tests/exp_test.html compares both).
// An account = bank + kind + last digits in the alert. A balance update {amount} at a moment: every payment after it
// shows the expected balance (that amount, plus money in, minus money out, in the order the emails arrived); payments
// before it never change. A balance the alert states is the balance from then on. Marks: ok (green) the email's balance
// is the one expected · est (yellow) the email states none · fix (red) corrected by the email, or by an update made
// just before this payment · "" no balance known yet.
const ACCT_KINDS = ["acct_alias", "acct_link", "acct_balance"];
const EXP_KINDS = ["ignore_tx", "ignore_payee", "payee_cat", "setting", ...ACCT_KINDS, "manual_tx"];
// A payment added by hand (e.g. its bank email never came): kind "manual_tx", key "m" + 12 hex digits, value one
// canonical JSON ("" = deleted). Same checks and stored form as clean_manual in tracker_core.py and cleanManual_ in the script.
const MANUAL_KEY = /^m[0-9a-f]{12}$/;
function cleanManual(key, value) {
  if (!MANUAL_KEY.test(String(key || ""))) return null;
  value = value === null || value === undefined ? "" : String(value);
  if (value === "") return "";
  let d; try { d = JSON.parse(value); } catch (e) { return null; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const day = String(d.date || ""), at = String(d.received_at || "");
  let a = d.amount;
  if (typeof a === "string") { if (!/^\s*\d+(\.\d+)?\s*$/.test(a)) return null; a = Number(a); }
  else if (typeof a !== "number") return null;
  const txt = v => String(v ?? "").replace(/[\x00-\x1f\x7f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  const payee = txt(d.payee) || "Added by hand", inst = txt(d.instrument), m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate()) return null;
  if ((at && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(at)) || (d.direction !== "debit" && d.direction !== "credit") ||
      !(a > 0 && a < 1e11) || payee.length > 60 || inst.length > 60) return null;
  return JSON.stringify({date: day, received_at: at, amount: (Math.floor(a * 100 + 0.5) / 100).toFixed(2), direction: d.direction, payee, instrument: inst});
}
function manualTx(key, value) {
  const v = cleanManual(key, value);
  if (!v) return null;
  const d = JSON.parse(v);
  return {id: key, date: d.date, amount: Number(d.amount), direction: d.direction, payee: d.payee, vpa: "", instrument: d.instrument,
    parser: "manual", subject: "Added by hand", received_at: d.received_at, stated_bal: "", message_id: ""};
}
// What a downloaded transaction must look like (same rules as apply_pull in expense_link.py).
const TX_ID = /^[\w:.\-]{1,100}$/, DAY = /^\d{4}-\d\d-\d\d$/, RECEIVED = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);  // would change the lists themselves, not add an entry
const STAMP_RX = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, STATED_RX = /^-?\d{1,12}(?:\.\d{1,2})?$/;
const instrumentLabel = s => String(s || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
function accountOf(instrument) {
  const m = /^(\S+)\s+(.*?)\s*(\d{3,})$/.exec(instrumentLabel(instrument));
  if (!m) return "";
  const mid = m[2].toLowerCase(), kind = /\bcc\b|credit/.test(mid) ? "cc" : mid.includes("debit") ? "dc" : "ac";
  return `${m[1].toLowerCase()}|${kind}|${m[3]}`;
}
const utcStamp = d => d.toISOString().slice(0, 19) + "Z";
function txStamp(t) {
  const r = String(t.received_at || "");
  return STAMP_RX.test(r) ? r : utcStamp(new Date(String(t.date) + "T23:59:59"));
}
const paise = a => Math.floor(Number(a) * 100 + 0.5);
function balanceValue(v) {
  if (!v) return null;
  let a;
  try { a = JSON.parse(v).amount; } catch (e) { return null; }
  if (typeof a === "string") { if (!/^\s*-?\d+(\.\d+)?\s*$/.test(a)) return null; a = Number(a); }
  else if (typeof a !== "number") return null;
  return Math.abs(a) < 1e11 ? paise(a) : null;
}
/** The one accepted form of an account choice, or null (same checks as the script and the laptop). */
function cleanAcct(kind, key, value) {
  key = String(key || ""); value = value === null || value === undefined ? "" : String(value);
  if (!ACCT_KINDS.includes(kind) || !key || key.length > 200) return null;
  if (kind === "acct_alias") return value.replace(/\s+/g, " ").trim().slice(0, 40);
  if (kind === "acct_link") return value.length <= 120 && value.trim() !== key ? value.trim() : null;
  const i = key.lastIndexOf("|");
  if (i <= 0 || !STAMP_RX.test(key.slice(i + 1))) return null;
  if (value === "") return "";
  const p = balanceValue(value);
  return p === null ? null : `{"amount": ${String(p / 100)}}`;
}
function accountBook(txs, choices) {
  const alias = {}, link = {}, ups = {}, labels = {};
  for (const [kind, key, value] of choices) {
    if (kind === "acct_alias" && value) alias[key] = value;
    else if (kind === "acct_link" && value && value !== key) link[key] = value;
    else if (kind === "acct_balance") {
      const i = key.lastIndexOf("|"), acct = key.slice(0, i), at = key.slice(i + 1), p = balanceValue(value);
      if (i > 0 && STAMP_RX.test(at) && p !== null) (ups[acct] ||= []).push([at, p]);
    }
  }
  for (const t of txs) { const a = accountOf(t.instrument); if (a) { const l = instrumentLabel(t.instrument); (labels[a] ||= {})[l] = (labels[a][l] || 0) + 1; } }
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const eff = a => has(link, a) && !has(link, link[a]) ? link[a] : a;
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  const label = a => { const ls = labels[a]; return ls ? Object.entries(ls).sort((x, y) => y[1] - x[1] || cmp(x[0], y[0]))[0][0] : a; };
  const kindOf = a => a.split("|")[1] === "cc" ? "card" : "bank";
  const groups = {};
  for (const t of txs) { const a = accountOf(t.instrument); if (a) (groups[eff(a)] ||= []).push(t); }
  for (const a of Object.keys(ups)) if (eff(a) !== a) { (ups[eff(a)] ||= []).push(...ups[a]); delete ups[a]; }
  const out = {}, accounts = [];
  const ids = new Set([...Object.keys(groups), ...Object.keys(ups), ...Object.keys(labels).map(eff)]);
  for (const aid of ids) {
    const rows = (groups[aid] || []).map(t => [txStamp(t), String(t.id), t]).sort((x, y) => cmp(x[0], y[0]) || cmp(x[1], y[1]));
    const upd = (ups[aid] || []).slice().sort((x, y) => cmp(x[0], y[0]) || x[1] - y[1]);
    let cur = null, i = 0, pending = null;
    const hist = [];
    const takeUpdate = ([at, p]) => {
      if (cur === null) hist.push({at, amount: p / 100, mark: "", diff: null});
      else { const d = p - cur; hist.push({at, amount: p / 100, mark: d ? "fix" : "ok", diff: d ? d / 100 : null}); if (d) pending = d; }
      cur = p;
    };
    for (let n = 0; n < rows.length; n++) {
      const [st, id, t] = rows[n];
      while (i < upd.length && upd[i][0] < st) takeUpdate(upd[i++]);
      if (cur !== null) cur += (t.direction === "credit" ? 1 : -1) * paise(t.amount);
      const s = String(t.stated_bal || ""), info = {acct: aid, bal: null, mark: "", diff: null, by: ""};
      if (STATED_RX.test(s)) {
        const sp = paise(s);
        if (cur !== null && sp !== cur) Object.assign(info, {mark: "fix", diff: (sp - cur) / 100, by: "email"});
        else info.mark = "ok";
        cur = sp;
      } else if (cur !== null) info.mark = "est";
      if (pending !== null) { Object.assign(info, {mark: "fix", diff: pending / 100, by: "you"}); pending = null; }
      // A balance set "after this payment" carries this payment's time: it applies right here (after the last payment
      // of that same moment), so this row shows that figure and later ones work from it.
      if (n + 1 === rows.length || rows[n + 1][0] !== st) {
        while (i < upd.length && upd[i][0] === st) {
          takeUpdate(upd[i++]);
          info.by = "you";
          if (pending !== null) { Object.assign(info, {mark: "fix", diff: pending / 100, by: "you"}); pending = null; }
          else if (info.mark === "" || info.mark === "est") info.mark = "ok";
        }
      }
      if (cur !== null) info.bal = cur / 100;
      out[id] = info;
    }
    while (i < upd.length) takeUpdate(upd[i++]);
    const members = Object.keys(labels).filter(a => a !== aid && eff(a) === aid).sort(cmp);
    accounts.push({id: aid, name: alias[aid] || label(aid), alias: alias[aid] || "", label: label(aid), kind: kindOf(aid), part_of: "",
      members: members.map(m => ({id: m, name: alias[m] || label(m)})), count: rows.filter(r => r[2].direction !== "balance").length, balance: cur === null ? null : cur / 100, updates: hist.reverse()});
  }
  for (const a of Object.keys(labels)) if (eff(a) !== a)
    accounts.push({id: a, name: alias[a] || label(a), alias: alias[a] || "", label: label(a), kind: kindOf(a), part_of: eff(a), members: [],
      count: txs.filter(t => accountOf(t.instrument) === a && t.direction !== "balance").length, balance: null, updates: []});
  accounts.sort((x, y) => (x.part_of ? 1 : 0) - (y.part_of ? 1 : 0) || cmp(x.name.toLowerCase(), y.name.toLowerCase()) || cmp(x.id, y.id));
  return {tx: out, accounts};
}

class ExpenseStore {
  constructor(state = null, persist = null) {
    state = state || {};
    this.tx = state.tx || {};            // id -> transaction from the Gmail script
    this.edits = state.edits || {};      // "kind|key" -> {kind, key, value, rev, device, dirty}
    this.skipped = state.skipped || {};  // message_id -> bank email that had an amount but no payment
    this.cfg = state.cfg || {};          // exp_url, exp_token, exp_cursor, exp_last_sync, settings, last_scan
    this.persistFn = persist;
  }
  async save() { if (this.persistFn) await this.persistFn({tx: this.tx, edits: this.edits, skipped: this.skipped, cfg: this.cfg}); }
  linked() { return !!(this.cfg.exp_url && this.cfg.exp_token); }
  settings() {
    const s = Object.assign({}, EXP_DEFAULTS, this.cfg.settings || {});
    for (const e of Object.values(this.edits)) if (e.kind === "setting") { try { s[e.key] = JSON.parse(e.value); } catch (x) { /* keep */ } }
    const list = v => (Array.isArray(v) ? v : String(v ?? "").split(/[,\n]/)).map(x => String(x).trim()).filter(Boolean);
    s.senders = list(s.senders); s.family_keywords = list(s.family_keywords);
    if (!s.senders.length) s.senders = EXP_DEFAULTS.senders.slice();
    s.since_days = +s.since_days || EXP_DEFAULTS.since_days; s.large_threshold = +s.large_threshold || EXP_DEFAULTS.large_threshold;
    return s;
  }
  overrides() { const o = {}; for (const e of Object.values(this.edits)) if (e.kind === "payee_cat" && e.value) o[e.key] = e.value; return o; }
  isIgnored(t) {
    const e = this.edits["ignore_tx|" + t.id];
    if (e && (e.value === "1" || e.value === "0")) return e.value === "1";
    const p = this.edits["ignore_payee|" + (t.payee || "").toLowerCase()];
    return !!(p && p.value === "1");
  }
  acctChoices() {
    return Object.values(this.edits).filter(e => ACCT_KINDS.includes(e.kind) && cleanAcct(e.kind, e.key, e.value) !== null).map(e => [e.kind, e.key, e.value]);
  }
  /** Every transaction: the ones read from bank emails plus the ones added by hand. */
  allTx() {
    const out = Object.values(this.tx);
    for (const e of Object.values(this.edits)) if (e.kind === "manual_tx" && !this.tx[e.key]) { const t = manualTx(e.key, e.value); if (t) out.push(t); }
    return out;
  }
  _tx(id) { return this.allTx().find(t => t.id === id) || null; }
  /** Accounts with their expected balances, and each transaction's account, balance and colour mark. */
  book() { return accountBook(this.allTx(), this.acctChoices()); }
  accounts() { return this.book().accounts; }
  /** Transactions between two dates with category, "counted", account and expected balance worked out, newest first. */
  list(from = "0000-00-00", to = "9999-99-99") {
    const ov = this.overrides(), fam = this.settings().family_keywords || [], b = this.book();
    const names = Object.fromEntries(b.accounts.map(a => [a.id, a.name]));
    const none = {acct: "", bal: null, mark: "", diff: null, by: ""};
    return this.allTx().filter(t => t.date >= from && t.date <= to)
      .map(t => { const i = b.tx[t.id] || none;
        return Object.assign({}, t, {category: t.direction === "balance" ? "Other" : categorize(t, ov, fam), ignored: this.isIgnored(t), account: i.acct, account_name: names[i.acct] || "",
          bal: i.bal, mark: i.mark, diff: i.diff, by: i.by}); })
      .sort((a, b) => { const x = txStamp(a), y = txStamp(b);  // no time = end of that day, as the balances count it
        return a.date < b.date ? 1 : a.date > b.date ? -1 : x < y ? 1 : x > y ? -1 : b.amount - a.amount; });
  }
  firstDate() { let m = null; for (const t of this.allTx()) if (!m || t.date < m) m = t.date; return m; }
  _edit(kind, key, value) { this.edits[kind + "|" + key] = {kind, key, value: String(value), rev: (this.edits[kind + "|" + key] || {}).rev || 0, dirty: 1}; }
  /** Add (no id) or change a payment by hand: {amount, direction, payee, account, date "YYYY-MM-DD", time "HH:MM"}. Returns its id. */
  saveManual(f, id = "") {
    if (id && (!MANUAL_KEY.test(id) || this.tx[id])) throw new ValidationError("Only payments added by hand can be changed");
    if (!id) { const b = new Uint8Array(6); crypto.getRandomValues(b); id = "m" + Array.from(b, x => x.toString(16).padStart(2, "0")).join(""); }
    const acct = f.account ? this._account(f.account) : null;
    const amount = Number(String(f.amount ?? "").replace(/,/g, "").trim());
    let at = "";
    if (f.time) {
      const d = new Date(`${f.date}T${f.time}:00`);
      if (isNaN(d.getTime())) throw new ValidationError("Enter a valid date and time");
      at = utcStamp(d);
    }
    const v = cleanManual(id, JSON.stringify({date: String(f.date || ""), received_at: at, amount: isFinite(amount) ? amount : -1,
      direction: f.direction === "credit" ? "credit" : "debit", payee: String(f.payee || ""), instrument: acct ? acct.label : ""}));
    if (!v) throw new ValidationError("Check the amount (more than 0), the date and the name (up to 60 letters)");
    this._edit("manual_tx", id, v);
    return id;
  }
  deleteManual(id) {
    const e = this.edits["manual_tx|" + id];
    if (!e || !e.value) throw new ValidationError("Payment not found");
    this._edit("manual_tx", id, "");
  }
  /** "The balance right after this payment was …": an update at this payment's own time, on its account. */
  setBalanceAfter(id, amount) {
    const t = this._tx(id), info = t ? this.book().tx[id] : null;
    if (!info || !info.acct) throw new ValidationError("This payment has no account, so it has no balance");
    return this.addBalance(info.acct, amount, txStamp(t));
  }
  setIgnored(id, ignored, wholePayee = false) {
    const t = this._tx(id); if (!t) throw new ValidationError("Transaction not found");
    if (wholePayee) {
      const key = (t.payee || "").toLowerCase();
      this._edit("ignore_payee", key, ignored ? "1" : "0");
      // one-off choices for this payee give way to the new "all payments" choice
      for (const x of this.allTx()) if ((x.payee || "").toLowerCase() === key && this.edits["ignore_tx|" + x.id] && this.edits["ignore_tx|" + x.id].value !== "") this._edit("ignore_tx", x.id, "");
    } else this._edit("ignore_tx", id, ignored ? "1" : "0");
  }
  setPayeeCategory(payee, category) {
    if (!EXP_CATEGORIES.includes(category)) throw new ValidationError("Unknown category");
    this._edit("payee_cat", String(payee || "").toLowerCase(), category);
  }
  setSetting(key, value) {
    if (!["senders", "since_days", "family_keywords", "large_threshold"].includes(key)) throw new ValidationError("Unknown setting");
    this._edit("setting", key, JSON.stringify(value));
  }
  _account(id) { const a = this.accounts().find(x => x.id === id); if (!a) throw new ValidationError("Account not found"); return a; }
  setAlias(id, name) { this._account(id); this._edit("acct_alias", id, cleanAcct("acct_alias", id, name)); }
  /** Make account `id` part of account `to` (they then share one balance); to = "" separates it again. */
  linkAccount(id, to) {
    const a = this._account(id);
    if (to) { const b = this._account(to); if (to === id || b.part_of || a.members.length) throw new ValidationError("These two can't be joined"); }
    this._edit("acct_link", id, to || "");
  }
  /** "My bank shows this balance now." Payments before this moment keep their balances. Returns the update's time. */
  addBalance(id, amount, at = utcStamp(new Date())) {
    const a = this._account(id);
    if (a.part_of) throw new ValidationError("Update the balance on the account it is part of");
    const n = typeof amount === "number" ? amount : Number(String(amount ?? "").replace(/,/g, "").trim());
    if (String(amount ?? "").trim() === "" || !isFinite(n) || !(Math.abs(n) < 1e11)) throw new ValidationError("Enter the balance as a number");
    const v = cleanAcct("acct_balance", `${id}|${at}`, JSON.stringify({amount: n}));
    if (v === null) throw new ValidationError("Enter the balance as a number");
    this._edit("acct_balance", `${id}|${at}`, v);
    return at;
  }
  deleteBalance(id, at) {
    const e = this.edits[`acct_balance|${id}|${at}`];
    if (!e || !e.value) throw new ValidationError("Update not found");
    this._edit("acct_balance", `${id}|${at}`, "");
  }
  pendingEdits() { return Object.values(this.edits).filter(e => e.dirty).map(e => ({kind: e.kind, key: e.key, value: e.value})); }
  pendingCount() { return Object.values(this.edits).filter(e => e.dirty).length; }
  applyPull(res) {
    let n = 0;
    // Only well-formed rows are kept: a malformed one (wrong types, odd ids) must never break the screens or the stored lists.
    const text = (v, n = 300) => String(v ?? "").slice(0, n), safeKey = k => typeof k === "string" && !UNSAFE_KEYS.has(k);
    for (const t of Array.isArray(res.tx) ? res.tx : []) {
      const amount = Number(t && t.amount), stated = String((t && t.stated_bal) || ""), okStated = /^\d{1,12}\.\d\d$/.test(stated);
      // a balance alert: no payment, only the balance the bank states
      const isBal = !!t && t.direction === "balance" && amount === 0 && okStated;
      if (!t || !TX_ID.test(String(t.id)) || UNSAFE_KEYS.has(String(t.id)) || MANUAL_KEY.test(String(t.id)) || !DAY.test(String(t.date)) ||
          !(isBal || (amount > 0 && amount < 1e11 && (t.direction === "debit" || t.direction === "credit")))) continue;
      const id = String(t.id), old = this.tx[id] || {}, got = String(t.received_at || ""), mid = String(t.message_id || "");
      this.tx[id] = {id, date: String(t.date), amount, direction: t.direction, payee: text(t.payee),
        vpa: text(t.vpa), instrument: text(t.instrument), parser: text(t.parser, 40), subject: text(t.subject, 200),
        received_at: RECEIVED.test(got) ? got : old.received_at || "",
        stated_bal: okStated ? stated : old.stated_bal || "",
        message_id: MSG_ID.test(mid) ? mid : old.message_id || ""}; n++; }
    for (const e of Array.isArray(res.edits) ? res.edits : []) {
      if (!e || !safeKey(e.kind) || !safeKey(e.key) || !EXP_KINDS.includes(e.kind)) continue;
      e.value = String(e.value ?? "");
      const k = e.kind + "|" + e.key, mine = this.edits[k];
      if (mine && mine.dirty) continue;  // a newer change made here is still waiting to upload
      if (ACCT_KINDS.includes(e.kind) && cleanAcct(e.kind, e.key, e.value) === null) continue;
      if (e.kind === "manual_tx") { const v = cleanManual(e.key, e.value); if (v === null) continue; e.value = v; }
      this.edits[k] = {kind: e.kind, key: e.key, value: e.value, rev: e.rev, device: e.device, dirty: 0};
    }
    for (const s of Array.isArray(res.skipped) ? res.skipped : []) {  // message ids come from the emails themselves
      if (!s || !safeKey(s.message_id) || s.message_id.length > 300) continue;
      if (s.gone) delete this.skipped[s.message_id];
      else this.skipped[s.message_id] = {message_id: s.message_id, date: text(s.date, 10), sender: text(s.sender, 200), subject: text(s.subject, 200), snippet: text(s.snippet)};
    }
    if (res.settings && typeof res.settings === "object" && !Array.isArray(res.settings)) this.cfg.settings = res.settings;
    if (res.last_scan) this.cfg.last_scan = res.last_scan;
    this.cfg.exp_cursor = Number(res.rev || this.cfg.exp_cursor || 0);
    return n;
  }
  /** Backup of my expenses (transactions + my choices) as one JSON object. */
  backup() { return {app: "money-manager-expenses", version: 1, exported_at: nowUtc(), tx: Object.values(this.tx), edits: Object.values(this.edits).map(e => ({kind: e.kind, key: e.key, value: e.value}))}; }
}

/** Phone ↔ my Gmail script: upload my choices, read new bank emails (maxScans 0: skip that), download everything new. */
async function expSync(store, call, onProgress = () => {}, maxScans = 40) {
  const report = {read: 0, added: 0, pushed: 0, pulled: 0, changes: 0, more: false, busy: false, refused: []};
  const edits = store.pendingEdits();
  for (let i = 0; i < edits.length; i += 500) {
    const chunk = edits.slice(i, i + 500), res = await call("push", {edits: chunk});
    for (const r of res.results || []) {
      const e = store.edits[r.kind + "|" + r.key];
      const sent = chunk.find(c => c.kind === r.kind && c.key === r.key);
      if (e && r.status === "ok" && sent && e.value === sent.value) { e.dirty = 0; e.rev = r.rev; report.pushed++; }
      else if (e && r.status === "error" && sent && e.value === sent.value) {
        // Refused: undo it here and download everything again, so this phone shows what every other device shows.
        delete store.edits[r.kind + "|" + r.key]; store.cfg.tx_fields = 0; report.refused.push(r.kind);
      }
    }
    await store.save();
  }
  let scanError = null;
  try {
    for (let i = 0; i < maxScans; i++) {
      const r = await call("scan", {budget_ms: 20000});
      report.read += r.processed || 0; report.added += r.added || 0; report.more = !!r.more;
      onProgress(r);
      if (r.busy) { report.busy = true; break; }  // Gmail asked to slow down: the rest is read on a later sync
      if (!r.more) break;
    }
  } catch (e) { scanError = e; }  // trouble reading Gmail must not hold back the other device's changes
  const res = await call("pull", {since: (store.cfg.tx_fields || 0) < TX_FIELDS ? 0 : Number(store.cfg.exp_cursor || 0)});
  report.pulled = store.applyPull(res);
  report.changes = report.pulled + (res.edits || []).length + (res.skipped || []).length + report.pushed + report.refused.length;
  store.cfg.tx_fields = TX_FIELDS;
  store.cfg.exp_last_sync = new Date().toISOString();
  if (maxScans && !scanError) store.cfg.exp_last_scan = store.cfg.exp_last_sync;
  await store.save();
  if (scanError) throw scanError;
  return report;
}

root.MM = {COMPOUNDING, PAY_KINDS, INV_KINDS, TABLES, ValidationError, FamilyError, fdValue, investmentView, investmentMonths, loanLedger, loanMonths, takingLedger, TAKE_RATE, addMonths, dailyRate,
  Store, sync, makeClient, checkUrl, settings, labelOf, idbPersistence, todayIso, daysBetween, nowUtc, newId, num, tags,
  EXP_CATEGORIES, NON_SPEND, categorize, ExpenseStore, expSync, accountBook, accountOf, cleanAcct, cleanManual, manualTx, gmailLink, txStamp};
})(typeof window !== "undefined" ? window : globalThis);
