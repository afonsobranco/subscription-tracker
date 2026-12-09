/* Subscription Tracker: pure logic (no DOM). Dates are plain 'YYYY-MM-DD' strings in the
   user's local calendar, handled as UTC day numbers so daylight saving never shifts them. */

export const APP_ID = 'subscription-tracker';
export const DATA_VERSION = 1;

export const CYCLES = {
  weekly: { label: 'Weekly', short: 'wk', perYear: 52 },
  monthly: { label: 'Monthly', short: 'mo', months: 1 },
  quarterly: { label: 'Quarterly', short: 'qtr', months: 3 },
  yearly: { label: 'Yearly', short: 'yr', months: 12 },
  custom: { label: 'Every N months', short: '' },
};

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'BRL', 'CAD', 'AUD', 'JPY', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'INR', 'MXN'];

/* Value of 1 unit of each currency in EUR. Approximate, set by hand; the user edits them. */
export const DEFAULT_RATES_EUR = {
  EUR: 1, USD: 0.86, GBP: 1.14, CHF: 1.07, BRL: 0.16, CAD: 0.62, AUD: 0.57, JPY: 0.0056,
  SEK: 0.091, NOK: 0.085, DKK: 0.134, PLN: 0.236, CZK: 0.041, HUF: 0.0026, INR: 0.0098, MXN: 0.047,
};

export const CATEGORY_COLORS = ['#e11d48', '#8b5cf6', '#2563eb', '#0891b2', '#16a34a', '#d97706', '#64748b', '#db2777', '#0d9488', '#ca8a04', '#7c3aed', '#ea580c'];

export const DEFAULT_CATEGORIES = [
  { id: 'streaming', name: 'Streaming', color: '#e11d48' },
  { id: 'music', name: 'Music', color: '#8b5cf6' },
  { id: 'software', name: 'Software', color: '#2563eb' },
  { id: 'cloud', name: 'Cloud', color: '#0891b2' },
  { id: 'fitness', name: 'Fitness', color: '#16a34a' },
  { id: 'news', name: 'News', color: '#d97706' },
  { id: 'other', name: 'Other', color: '#64748b' },
];

export function defaultSettings() {
  return {
    mainCurrency: 'EUR',
    rates: { ...DEFAULT_RATES_EUR },
    ratesUpdated: '',
    categories: DEFAULT_CATEGORIES.map(c => ({ ...c })),
    reminderDays: 3,
    lastBackup: '',
  };
}

/* ---------- Dates ---------- */

const DAY = 86400000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidISO(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

export function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); } // m is 1-12

export function parseISO(s) { const m = ISO_RE.exec(s); return { y: +m[1], m: +m[2], d: +m[3] }; }

export function toISO(y, m, d) { return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }

export function dayNum(s) { const { y, m, d } = parseISO(s); return Date.UTC(y, m - 1, d) / DAY; }

export function fromDayNum(n) { const dt = new Date(n * DAY); return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }

export function addDays(s, n) { return fromDayNum(dayNum(s) + n); }

export function daysBetween(a, b) { return dayNum(b) - dayNum(a); }

export function todayISO(now = new Date()) { return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate()); }

/* Add months, clamping to the month's last day. `anchor` is the day-of-month the billing is
   pinned to (e.g. 31), so 31 Jan → 28/29 Feb → 31 Mar instead of drifting to the 28th. */
export function addMonths(s, n, anchor) {
  const { y, m, d } = parseISO(s);
  const total = (y * 12 + (m - 1)) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  const want = anchor || d;
  return toISO(ny, nm, Math.min(want, daysInMonth(ny, nm)));
}

export function cycleMonths(sub) {
  if (sub.cycle === 'custom') return clampInt(sub.every, 1, 120, 1);
  return CYCLES[sub.cycle]?.months || 0;
}

/* The renewal after `date` for this subscription. */
export function nextAfter(sub, date) {
  if (sub.cycle === 'weekly') return addDays(date, 7);
  return addMonths(date, cycleMonths(sub), sub.anchor || parseISO(date).d);
}

/* Move a renewal date forward until it is today or later. Returns a new object (or the same
   one if nothing changed). Paused subscriptions keep moving too, so their date stays real. */
export function advance(sub, today) {
  if (!isValidISO(sub.next)) return sub;
  let next = sub.next, guard = 0;
  while (dayNum(next) < dayNum(today) && guard++ < 5000) next = nextAfter(sub, next);
  return next === sub.next ? sub : { ...sub, next };
}

/* All renewal dates within [from, to] inclusive. */
export function occurrences(sub, from, to) {
  const out = [];
  if (!isValidISO(sub.next)) return out;
  let d = advance(sub, from).next, guard = 0;
  while (dayNum(d) <= dayNum(to) && guard++ < 1000) { out.push(d); d = nextAfter(sub, d); }
  return out;
}

export function relDays(n) {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n < 0) return `${-n} days ago`;
  return `in ${n} days`;
}

/* ---------- Money ---------- */

export function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }

/* Accepts "12.99", "12,99", "1.299,00", "1,299.00", "€ 9" … */
export function parsePrice(input) {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? input : NaN;
  let s = String(input ?? '').replace(/[^\d.,-]/g, '');
  if (!s || s.includes('-')) return NaN;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(',', '.');
  } else {
    // Only one kind of separator: a single one is the decimal mark, several are thousands.
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    s = parts.length === 2 ? parts.join('.') : parts.join('');
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export function perYear(sub) {
  if (sub.cycle === 'weekly') return sub.price * CYCLES.weekly.perYear;
  const m = cycleMonths(sub);
  return m ? sub.price * 12 / m : 0;
}

export function perMonth(sub) { return perYear(sub) / 12; }

/* rates: value of 1 unit of each currency in the main currency. */
export function convert(amount, from, rates) {
  const r = rates?.[from];
  return Number.isFinite(r) && r > 0 ? amount * r : NaN;
}

/* Re-base a rate table when the main currency changes. */
export function rebaseRates(rates, newMain) {
  const base = rates[newMain];
  if (!(base > 0)) return { ...rates };
  const out = {};
  for (const [k, v] of Object.entries(rates)) out[k] = k === newMain ? 1 : v / base;
  return out;
}

export function ratesFor(main) { return rebaseRates(DEFAULT_RATES_EUR, main); }

export function totals(subs, settings) {
  let month = 0, year = 0, active = 0, paused = 0, missing = [];
  const byCat = {};
  for (const s of subs) {
    if (!s.active) { paused++; continue; }
    active++;
    const y = convert(perYear(s), s.currency, settings.rates);
    if (!Number.isFinite(y)) { missing.push(s.currency); continue; }
    year += y;
    byCat[s.category] = (byCat[s.category] || 0) + y;
  }
  month = year / 12;
  return { month, year, active, paused, byCat, missing: [...new Set(missing)] };
}

/* ---------- Validation / normalisation ---------- */

function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

function str(v, max = 200) { return typeof v === 'string' ? v.trim().slice(0, max) : (v == null ? '' : String(v).trim().slice(0, max)); }

export function newId() {
  try { if (globalThis.crypto?.randomUUID) return crypto.randomUUID(); } catch (e) {}
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function safeUrl(u) {
  u = str(u, 500);
  if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  try { const p = new URL(u); return p.protocol === 'http:' || p.protocol === 'https:' ? p.href : ''; } catch (e) { return ''; }
}

/* Turn anything into a valid subscription, or return { error }. */
export function normalizeSub(raw, categoryIds = DEFAULT_CATEGORIES.map(c => c.id)) {
  if (!raw || typeof raw !== 'object') return { error: 'not an object' };
  const name = str(raw.name, 80);
  if (!name) return { error: 'missing name' };
  const price = parsePrice(raw.price);
  if (!Number.isFinite(price)) return { error: `${name}: invalid price` };
  const cycle = Object.hasOwn(CYCLES, raw.cycle) ? raw.cycle : null;
  if (!cycle) return { error: `${name}: unknown billing cycle` };
  if (!isValidISO(raw.next)) return { error: `${name}: invalid renewal date` };
  const currency = typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency.toUpperCase()) ? raw.currency.toUpperCase() : 'EUR';
  const category = categoryIds.includes(raw.category) ? raw.category : 'other';
  const sub = {
    id: str(raw.id, 64) || newId(),
    name,
    price: round2(price),
    currency,
    cycle,
    every: cycle === 'custom' ? clampInt(raw.every, 1, 120, 1) : undefined,
    next: raw.next,
    anchor: clampInt(raw.anchor, 1, 31, parseISO(raw.next).d),
    category,
    payment: str(raw.payment, 120),
    url: safeUrl(raw.url),
    active: raw.active !== false,
    trialEnd: isValidISO(raw.trialEnd) ? raw.trialEnd : '',
    created: Number.isFinite(raw.created) ? raw.created : Date.now(),
  };
  if (raw.example === true) sub.example = true;
  if (sub.every === undefined) delete sub.every;
  return { sub };
}

export function normalizeCategories(list) {
  if (!Array.isArray(list)) return null;
  const out = [], seen = new Set();
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    const id = str(c.id, 40), name = str(c.name, 30);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : CATEGORY_COLORS[out.length % CATEGORY_COLORS.length] });
  }
  if (!seen.has('other')) out.push({ id: 'other', name: 'Other', color: '#64748b' });
  return out;
}

export function normalizeSettings(raw) {
  const s = defaultSettings();
  if (!raw || typeof raw !== 'object') return s;
  if (CURRENCIES.includes(raw.mainCurrency)) s.mainCurrency = raw.mainCurrency;
  s.rates = ratesFor(s.mainCurrency);
  if (raw.rates && typeof raw.rates === 'object') {
    for (const [k, v] of Object.entries(raw.rates)) {
      if (/^[A-Z]{3}$/.test(k) && Number.isFinite(+v) && +v > 0) s.rates[k] = +v;
    }
  }
  s.rates[s.mainCurrency] = 1;
  s.ratesUpdated = isValidISO(raw.ratesUpdated) ? raw.ratesUpdated : '';
  s.categories = normalizeCategories(raw.categories) || s.categories;
  s.reminderDays = clampInt(raw.reminderDays, 0, 30, 3);
  s.lastBackup = typeof raw.lastBackup === 'string' ? raw.lastBackup.slice(0, 30) : '';
  return s;
}

/* Parse a backup file's text. Returns { subs, settings, errors, skipped } or throws Error. */
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('This file is not valid JSON.'); }
  let list, rawSettings = null;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === 'object' && Array.isArray(data.subscriptions)) {
    if (data.app && data.app !== APP_ID) throw new Error(`This backup is from "${String(data.app).slice(0, 40)}", not Subscription Tracker.`);
    if (Number(data.version) > DATA_VERSION) throw new Error('This backup was made by a newer version of the app.');
    list = data.subscriptions;
    rawSettings = data.settings || null;
  } else throw new Error('No subscriptions found in this file.');
  if (list.length > 5000) throw new Error('This file has too many entries.');
  const settings = rawSettings ? normalizeSettings(rawSettings) : null;
  const catIds = (settings?.categories || DEFAULT_CATEGORIES).map(c => c.id);
  const subs = [], errors = [], ids = new Set();
  for (const raw of list) {
    const r = normalizeSub(raw, catIds);
    if (r.error) { errors.push(r.error); continue; }
    if (ids.has(r.sub.id)) r.sub.id = newId();
    ids.add(r.sub.id);
    subs.push(r.sub);
  }
  return { subs, settings, errors };
}

/* The backup as a plain object, with nothing time-dependent in it, so the manual backup file and the Drive copy share one format. */
export function backupObject(subs, settings) {
  return { app: APP_ID, version: DATA_VERSION, settings, subscriptions: subs };
}

export function makeBackup(subs, settings, now = new Date()) {
  const { app, version, ...rest } = backupObject(subs, settings);
  return JSON.stringify({ app, version, exported: now.toISOString(), ...rest }, null, 2);
}

/* Merge imported subscriptions into existing ones: same id → replaced, others added. */
export function mergeSubs(existing, incoming) {
  const map = new Map(existing.map(s => [s.id, s]));
  let added = 0, updated = 0;
  for (const s of incoming) { if (map.has(s.id)) updated++; else added++; map.set(s.id, s); }
  return { subs: [...map.values()], added, updated };
}

/* ---------- CSV ---------- */

function csvCell(v) {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s; // keep spreadsheets from running formulas
  return /[",\n\r;]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

export function toCSV(subs, settings) {
  const cats = Object.fromEntries(settings.categories.map(c => [c.id, c.name]));
  const main = settings.mainCurrency;
  const head = ['Name', 'Price', 'Currency', 'Billing cycle', 'Next renewal', 'Category', 'Payment / note', 'URL', 'Status', 'Trial ends', `Per month (${main})`, `Per year (${main})`];
  const rows = subs.map(s => {
    const y = convert(perYear(s), s.currency, settings.rates);
    return [s.name, s.price.toFixed(2), s.currency, cycleLabel(s), s.next, cats[s.category] || s.category, s.payment, s.url,
      s.active ? 'Active' : 'Paused', s.trialEnd, Number.isFinite(y) ? (y / 12).toFixed(2) : '', Number.isFinite(y) ? y.toFixed(2) : ''];
  });
  return '\ufeff' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function cycleLabel(sub) {
  if (sub.cycle === 'custom') { const n = cycleMonths(sub); return n === 1 ? 'Monthly' : `Every ${n} months`; }
  return CYCLES[sub.cycle]?.label || sub.cycle;
}

/* ---------- iCalendar (.ics) ---------- */

function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }

/* Fold lines at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
export function icsFold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { out.push(cur); cur = ''; bytes = 0; limit = 74; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const ymd = s => s.replace(/-/g, '');

function stamp(now) { return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

/* The RRULE for a subscription, written so month-end dates stay on the month's last day. */
export function rrule(sub) {
  if (sub.cycle === 'weekly') return 'FREQ=WEEKLY';
  const months = cycleMonths(sub);
  const anchor = sub.anchor || parseISO(sub.next).d;
  if (months === 12) {
    const { m } = parseISO(sub.next);
    return m === 2 && anchor >= 29 ? 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'FREQ=YEARLY';
  }
  const base = months === 1 ? 'FREQ=MONTHLY' : `FREQ=MONTHLY;INTERVAL=${months}`;
  if (anchor >= 31) return base + ';BYMONTHDAY=-1';
  if (anchor >= 29) {
    const days = []; for (let d = 28; d <= anchor; d++) days.push(d);
    return `${base};BYMONTHDAY=${days.join(',')};BYSETPOS=-1`;
  }
  return base;
}

export function money(amount, currency) {
  try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(amount); }
  catch (e) { return `${amount.toFixed(2)} ${currency}`; }
}

function alarm(days, text) {
  if (!(days > 0)) return [];
  // All-day events start at 00:00; this fires at 09:00, `days` days before.
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(text)}`, `TRIGGER:-P${days > 1 ? `${days - 1}D` : ''}T15H`, 'END:VALARM'];
}

export function subToEvents(sub, settings, now = new Date()) {
  const lines = [];
  const cat = settings.categories.find(c => c.id === sub.category)?.name || '';
  const price = money(sub.price, sub.currency);
  const desc = [`${price} · ${cycleLabel(sub)}`, cat && `Category: ${cat}`, sub.payment && `Payment: ${sub.payment}`, sub.url].filter(Boolean).join('\n');
  lines.push('BEGIN:VEVENT',
    `UID:${sub.id}@subscription-tracker`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;VALUE=DATE:${ymd(sub.next)}`,
    `DTEND;VALUE=DATE:${ymd(addDays(sub.next, 1))}`,
    `RRULE:${rrule(sub)}`,
    `SUMMARY:${icsEscape(`${sub.name} renews (${price})`)}`,
    `DESCRIPTION:${icsEscape(desc)}`,
    ...(sub.url ? [`URL:${sub.url}`] : []),
    'TRANSP:TRANSPARENT',
    ...alarm(settings.reminderDays, `${sub.name} renews in ${settings.reminderDays} day${settings.reminderDays === 1 ? '' : 's'} (${price})`),
    'END:VEVENT');
  if (sub.trialEnd && dayNum(sub.trialEnd) >= dayNum(todayISO(now))) {
    lines.push('BEGIN:VEVENT',
      `UID:${sub.id}-trial@subscription-tracker`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(sub.trialEnd)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(sub.trialEnd, 1))}`,
      `SUMMARY:${icsEscape(`${sub.name} free trial ends`)}`,
      `DESCRIPTION:${icsEscape(`Cancel before this date to avoid being charged ${price}.`)}`,
      'TRANSP:TRANSPARENT',
      ...alarm(Math.max(1, settings.reminderDays), `${sub.name} free trial ends soon`),
      'END:VEVENT');
  }
  return lines;
}

export function toICS(subs, settings, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//afonsobranco//Subscription Tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Subscriptions'];
  for (const s of subs) if (s.active) lines.push(...subToEvents(s, settings, now));
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

/* ---------- Examples ---------- */

export function exampleSubs(today) {
  const mk = (name, price, currency, cycle, inDays, category, extra = {}) => {
    const next = addDays(today, inDays);
    return { id: newId(), name, price, currency, cycle, next, anchor: parseISO(next).d, category, payment: '', url: '', active: true, trialEnd: '', created: Date.now(), example: true, ...extra };
  };
  return [
    mk('Netflix', 13.99, 'EUR', 'monthly', 4, 'streaming', { payment: 'Visa ••4242', url: 'https://www.netflix.com/' }),
    mk('Spotify Family', 21.99, 'EUR', 'monthly', 12, 'music', { payment: 'MB Way' }),
    mk('iCloud+ 200 GB', 2.99, 'EUR', 'monthly', 19, 'cloud', { payment: 'Apple ID' }),
    mk('ChatGPT Plus', 20, 'USD', 'monthly', 9, 'software', { payment: 'Visa ••4242' }),
    mk('Gym', 35, 'EUR', 'monthly', 26, 'fitness', { payment: 'Direct debit' }),
    mk('The Economist', 199, 'GBP', 'yearly', 140, 'news', { trialEnd: addDays(today, 6) }),
    mk('Domain name', 14, 'USD', 'yearly', 80, 'other', { active: false }),
  ];
}
