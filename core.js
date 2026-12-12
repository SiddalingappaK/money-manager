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
  "maturity_date", "tags", "notes", "status", "closed_date", "closed_amount", "owner", "private"];
const LOAN_FIELDS = ["borrower", "middleman", "principal", "rate", "rate_unit", "start_date", "due_date", "tags", "notes",
  "status", "closed_date", "close_note", "owner", "private"];
const PAY_FIELDS = ["loan_id", "date", "amount", "kind", "note", "entered_at"];
const TABLES = {investments: INV_FIELDS, loans: LOAN_FIELDS, payments: PAY_FIELDS};

class ValidationError extends Error {}
class FamilyError extends Error { constructor(msg, code = "error") { super(msg); this.code = code; } }

// ------------------------------------------------------------------ small helpers
const r2 = x => Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
function d(s, field = "date") {
  const v = String(s ?? "").slice(0, 10), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) { const t = Date.UTC(+m[1], +m[2] - 1, +m[3]); const back = new Date(t);
    if (back.getUTCFullYear() === +m[1] && back.getUTCMonth() === +m[2] - 1 && back.getUTCDate() === +m[3]) return v; }
  throw new ValidationError(`${field}: use a valid date (YYYY-MM-DD)`);
}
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
const str = v => String(v ?? "").trim();
// Same shape as Python's datetime.now(timezone.utc).isoformat(timespec="microseconds")
const nowUtc = () => new Date().toISOString().replace("Z", "000+00:00");
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("")).replace(/-/g, "").slice(0, 16);
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

// ------------------------------------------------------------------ investments
function fdValue(principal, rate, start, on, compounding = "quarterly") {
  const days = Math.max(0, daysBetween(start, on)), t = days / 365, r = rate / 100;
  const n = compounding in COMPOUNDING ? COMPOUNDING[compounding] : 4;
  return n === 0 ? principal * (1 + r * t) : principal * Math.pow(1 + r / n, n * t);
}

function investmentView(row, asof) {
  const inv = Object.assign({}, row);
  const start = d(inv.start_date), mat = inv.maturity_date ? d(inv.maturity_date) : null;
  const closed = inv.status === "closed" && inv.closed_date;
  let on = mat ? minD(asof, mat) : asof;
  if (closed) on = minD(on, d(inv.closed_date));
  const p = +inv.principal, r = +inv.rate, comp = inv.compounding;
  let value, earned, mv, mi;
  if (inv.payout === "payout") {
    earned = p * (r / 100) * Math.max(0, daysBetween(start, on)) / 365;
    value = p; mv = mat ? p : null; mi = mat ? p * (r / 100) * daysBetween(start, mat) / 365 : null;
  } else {
    value = fdValue(p, r, start, on, comp); earned = value - p;
    mv = mat ? fdValue(p, r, start, mat, comp) : null; mi = mat ? mv - p : null;
  }
  if (closed && inv.closed_amount) { value = +inv.closed_amount; earned = value - p; }
  return Object.assign(inv, {
    value_today: r2(value), interest_earned: r2(earned),
    maturity_value: mv !== null ? r2(mv) : null, maturity_interest: mi !== null ? r2(mi) : null,
    days_left: mat ? daysBetween(asof, mat) : null, matured: !!(mat && asof >= mat && inv.status !== "closed"),
  });
}

// ------------------------------------------------------------------ lending
const dailyRate = (rate, unit) => (rate / 100) * (unit === "month" ? 12 : 1) / 365;

function loanLedger(loan, payments, asof) {
  const start = d(loan.start_date);
  let end = asof;
  if (loan.status === "closed" && loan.closed_date) end = minD(end, d(loan.closed_date));
  const dr = dailyRate(+loan.rate, loan.rate_unit);
  let principal = +loan.principal, lent = principal, due = 0, accrued = 0, paidInt = 0, paidPrin = 0, extra = 0;
  let cursor = start, lastPayment = null;
  const rows = [];
  const sorted = [...payments].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 :
    (a.entered_at || "") < (b.entered_at || "") ? -1 : (a.entered_at || "") > (b.entered_at || "") ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const p of sorted) {
    const pd = d(p.date);
    if (pd > end) continue;
    if (pd > cursor) { const acc = principal * dr * daysBetween(cursor, pd); due += acc; accrued += acc; cursor = pd; }
    const amt = +p.amount;
    let toInt = 0, toPrin = 0;
    if (p.kind === "interest") { toInt = amt; due -= amt; paidInt += amt; }
    else if (p.kind === "repayment") {
      toInt = Math.min(amt, Math.max(due, 0)); due -= toInt; paidInt += toInt; toPrin = amt - toInt;
      if (toPrin > principal) { extra += toPrin - principal; toPrin = principal; }
      principal -= toPrin; paidPrin += toPrin;
    } else if (p.kind === "topup") { principal += amt; lent += amt; }
    if (p.kind === "interest" || p.kind === "repayment") lastPayment = pd;
    rows.push(Object.assign({}, p, {to_interest: r2(toInt), to_principal: r2(toPrin), principal_after: r2(principal), interest_due_after: r2(due)}));
  }
  if (end > cursor) { const acc = principal * dr * daysBetween(cursor, end); due += acc; accrued += acc; }
  const summary = {
    lent: r2(lent), outstanding: r2(principal), interest_accrued: r2(accrued), interest_paid: r2(paidInt),
    principal_repaid: r2(paidPrin), interest_due: r2(due), total_due: r2(principal + Math.max(due, 0)),
    advance_interest: due < 0 ? r2(-due) : 0, overpaid: r2(extra), received: r2(paidInt + paidPrin + extra),
    monthly_interest: r2(principal * dr * 365 / 12), last_payment: lastPayment,
    days_since_payment: daysBetween(lastPayment || start, asof), settled: principal < 0.5 && due < 0.5,
    yearly_rate: r2(+loan.rate * (loan.rate_unit === "month" ? 12 : 1)),
  };
  return {summary, rows};
}

// ------------------------------------------------------------------ store (local copy, works offline)
class Store {
  constructor(state = null, persist = null) {
    this.data = state && state.data ? state.data : {investments: {}, loans: {}, payments: {}};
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
    const id = data.id || newId();
    const inv = {
      kind: INV_KINDS.includes(data.kind) ? data.kind : "FD", name: str(data.name), institution: str(data.institution), holder: str(data.holder),
      principal: num(data.principal, "Amount", 1, 1e11), rate: num(data.rate, "Interest rate", 0, 100),
      compounding: data.compounding in COMPOUNDING ? data.compounding : "quarterly", payout: data.payout === "payout" ? "payout" : "cumulative",
      start_date: d(data.start_date, "Start date"), maturity_date: data.maturity_date ? d(data.maturity_date, "Maturity date") : null,
      tags: tags(data.tags), notes: str(data.notes), status: data.status === "closed" ? "closed" : "active",
      closed_date: data.closed_date ? d(data.closed_date, "Closed date") : null,
      closed_amount: data.closed_amount !== undefined && data.closed_amount !== null && data.closed_amount !== "" ? num(data.closed_amount, "Amount received", 0, 1e11) : null,
    };
    if (!inv.name) inv.name = `${inv.kind} ${inv.institution}`.trim();
    if (inv.maturity_date && inv.maturity_date < inv.start_date) throw new ValidationError("Maturity date must be after the start date");
    if (inv.status === "active") inv.closed_date = inv.closed_amount = null;
    this._ownerPrivate("investments", data.id, data, inv);
    this._localEdit("investments", id, inv);
    return id;
  }
  listInvestments(asof = todayIso()) {
    return this.rows("investments").filter(r => !r.deleted).map(r => investmentView(r, asof))
      .sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : 0));
  }

  saveLoan(data) {
    const id = data.id || newId();
    const loan = {
      borrower: str(data.borrower), middleman: str(data.middleman), principal: num(data.principal, "Amount lent", 1, 1e11),
      rate: num(data.rate, "Interest rate", 0, 100), rate_unit: data.rate_unit === "year" ? "year" : "month",
      start_date: d(data.start_date, "Date lent"), due_date: data.due_date ? d(data.due_date, "Due date") : null,
      tags: tags(data.tags), notes: str(data.notes),
    };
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
    this._localEdit("payments", id, {loan_id: loan.id, date: pd, amount: num(data.amount, "Amount", 0.01, 1e11), kind: data.kind,
      note: str(data.note), entered_at: (old && old.entered_at) || data.entered_at || nowUtc()});
    return id;
  }
  deletePayment(id) { if (this.data.payments[id]) this._localEdit("payments", id, {deleted: 1}); }
  closeLoan(id, closedDate, note = "", force = false) {
    const loan = this.getLoan(id), cd = d(closedDate, "Close date");
    const {summary} = loanLedger(Object.assign({}, loan, {status: "open"}), this.paymentsFor(id), cd);
    if (!summary.settled && !force) {
      const f = x => x.toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
      throw new ValidationError(`Still owed on ${cd}: principal ₹${f(summary.outstanding)} + interest ₹${f(Math.max(summary.interest_due, 0))}. ` +
        "Record the final repayment first, or close anyway as settled/waived.");
    }
    this._localEdit("loans", id, {status: "closed", closed_date: cd, close_note: note});
  }
  reopenLoan(id) { this.getLoan(id); this._localEdit("loans", id, {status: "open", closed_date: null, close_note: ""}); }
  deleteRow(table, id) {
    if (!["investments", "loans"].includes(table)) throw new ValidationError("bad table");
    if (table === "loans") this.rows("payments").filter(p => p.loan_id === id && !p.deleted).forEach(p => this._localEdit("payments", p.id, {deleted: 1}));
    if (this.data[table][id]) this._localEdit(table, id, {deleted: 1});
  }
  listLoans(asof = todayIso()) {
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
    const loan = this.getLoan(id), {summary, rows} = loanLedger(loan, this.paymentsFor(id), asof);
    return {loan: Object.assign(loan, summary), payments: rows};
  }

  // ---- family sync bookkeeping (mirrors finance_core.py)
  pendingChanges() {
    const out = [];
    for (const [table, fields] of Object.entries(TABLES)) {
      this.rows(table).filter(r => r.dirty).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).forEach(r => {
        const data = {}; fields.forEach(f => { data[f] = r[f] === undefined ? null : r[f]; });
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
    const defaults = {principal: 0, rate: 0, start_date: "1970-01-01", name: "", borrower: "", amount: 0, date: "1970-01-01", kind: "interest", loan_id: ""};
    Object.entries(defaults).forEach(([f, v]) => { if (fields.includes(f) && (vals[f] === null || vals[f] === undefined) && !(ex && ex[f] !== undefined && !(f in data))) vals[f] = v; });
    if (ex) Object.assign(ex, vals); else this.data[table][rec.id] = Object.assign({local_rev: 0}, vals);
    return true;
  }
  removeLocal(table, ids) {
    ids.forEach(id => {
      delete this.data[table][id];
      if (table === "loans") this.rows("payments").filter(p => p.loan_id === id).forEach(p => delete this.data.payments[p.id]);
    });
  }

  // ---- backup (same file format as the desktop "Backup" button)
  backup() {
    const strip = r => { const o = Object.assign({}, r); delete o.dirty; delete o.local_rev; return o; };
    return {app: "Expense Tracker", kind: "finance-backup", version: 2, exported_at: new Date().toISOString().slice(0, 19),
      investments: this.rows("investments").filter(r => !r.deleted).map(strip),
      loans: this.rows("loans").filter(r => !r.deleted).map(strip),
      loan_payments: this.rows("payments").filter(r => !r.deleted).sort((a, b) => ((a.entered_at || "") < (b.entered_at || "") ? -1 : 1)).map(strip)};
  }
  restore(data, mode = "merge") {
    if (!data || typeof data !== "object" || data.kind !== "finance-backup") throw new ValidationError("This file is not a Money Manager investments/lending backup");
    const snapshot = JSON.stringify(this.data), counts = {};
    try {
      if (mode === "replace") ["investments", "loans"].forEach(t => this.rows(t).filter(r => !r.deleted).forEach(r => this.deleteRow(t, r.id)));
      counts.investments = (data.investments || []).map(i => { const id = this.saveInvestment(Object.assign({}, i)); this.data.investments[id].deleted = 0; return id; }).length;
      counts.loans = (data.loans || []).map(l => {
        const id = this.saveLoan(Object.assign({}, l)); this.data.loans[id].deleted = 0;
        if (l.status === "closed") this._localEdit("loans", id, {status: "closed", closed_date: l.closed_date, close_note: l.close_note || ""});
        return id; }).length;
      counts.loan_payments = (data.loan_payments || []).map(p => { const id = this.addPayment(Object.assign({}, p)); this.data.payments[id].deleted = 0; return id; }).length;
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
  return `${data.kind} ₹${data.amount} on ${data.date}`;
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
          `(${String(rec.updated_at || "").slice(0, 16).replace("T", " ")} UTC). Their version is shown now; redo your change if needed.`);
      } else report.errors.push(`${labelOf(c.table, c.data)}: ${r.error}`);
    }
    await store.save();
  }
  const res = await call("pull", {since: parseInt(store.cfg.family_cursor || 0, 10)});
  for (const table of Object.keys(TABLES)) {
    for (const rec of (res.rows || {})[table] || []) if (store.applyRemote(table, rec)) report.pulled++;
    const ids = (res.removed || {})[table] || [];
    if (ids.length) { store.removeLocal(table, ids); report.removed += ids.length; }
  }
  report.cursor = parseInt(res.rev || store.cfg.family_cursor || 0, 10);
  report.members = res.members || [];
  store.cfg.family_cursor = report.cursor;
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

root.MM = {COMPOUNDING, PAY_KINDS, INV_KINDS, TABLES, ValidationError, FamilyError, fdValue, investmentView, loanLedger, dailyRate,
  Store, sync, makeClient, checkUrl, settings, labelOf, idbPersistence, todayIso, daysBetween, nowUtc, newId, num, tags,
  EXP_CATEGORIES, NON_SPEND, categorize, ExpenseStore, expSync, accountBook, accountOf, cleanAcct, cleanManual, manualTx, gmailLink, txStamp};
})(typeof window !== "undefined" ? window : globalThis);
