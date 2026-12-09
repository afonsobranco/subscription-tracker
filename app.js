import * as C from './core.js';

/* ---------- Storage (keys prefixed: the origin is shared with other tools) ---------- */
const KEY = 'subscription-tracker-data';
const THEME_KEY = 'subscription-tracker-theme';
const UI_KEY = 'subscription-tracker-ui';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

let today = C.todayISO();
let state = { subs: [], settings: C.defaultSettings() };
let ui = { q: '', cat: 'all', status: 'all', sort: 'next', nudgeHidden: '' };

function load() {
  const raw = lsGet(KEY);
  if (raw) {
    try {
      const data = JSON.parse(raw);
      const settings = C.normalizeSettings(data.settings);
      const ids = settings.categories.map(c => c.id);
      const subs = [];
      for (const s of Array.isArray(data.subs) ? data.subs : []) { const r = C.normalizeSub(s, ids); if (r.sub) subs.push(r.sub); }
      state = { subs, settings };
    } catch (e) {
      lsSet(KEY + '-unreadable-' + Date.now(), raw); // keep what we couldn't read instead of overwriting it
    }
  }
  try { ui = { ...ui, ...JSON.parse(lsGet(UI_KEY) || '{}') }; } catch (e) {}
  ui.q = '';
}

function persist() {
  const ok = lsSet(KEY, JSON.stringify({ version: C.DATA_VERSION, subs: state.subs, settings: state.settings }));
  $('#storage-banner').hidden = ok;
}
/* Every normal save also tells Tuna Sync (Drive) that something changed. Pulls from Drive use persist() so they never echo back. */
function save() {
  persist();
  try { window.TunaSync?.changed('subscription-tracker'); } catch (e) {}
}
function saveUI() { lsSet(UI_KEY, JSON.stringify({ cat: ui.cat, status: ui.status, sort: ui.sort, nudgeHidden: ui.nudgeHidden })); }

function snapshot() { return JSON.parse(JSON.stringify(state)); }
function restore(snap) { state = snap; save(); renderAll(); }

/* Move past renewal dates to their next cycle. */
function autoAdvance() {
  let changed = false;
  state.subs = state.subs.map(s => { const n = C.advance(s, today); if (n !== s) changed = true; return n; });
  if (changed) save();
}

/* ---------- Formatting ---------- */
const S = () => state.settings;
const main = () => S().mainCurrency;
const money = (n, cur = main()) => C.money(n, cur);
const catOf = id => S().categories.find(c => c.id === id) || { id: 'other', name: 'Other', color: '#64748b' };
const yearlyMain = s => C.convert(C.perYear(s), s.currency, S().rates);
const fmtDate = (iso, opts = {}) => {
  const { y, m, d } = C.parseISO(iso);
  const sameYear = y === C.parseISO(today).y;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(sameYear && !opts.year ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
};
const monthShort = iso => { const { y, m, d } = C.parseISO(iso); return new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))); };
const cycleSuffix = s => s.cycle === 'weekly' ? '/wk' : s.cycle === 'monthly' ? '/mo' : s.cycle === 'quarterly' ? '/qtr' : s.cycle === 'yearly' ? '/yr' : (C.cycleMonths(s) === 1 ? '/mo' : `/${C.cycleMonths(s)} mo`);
const initial = name => (Array.from(name.trim())[0] || '?').toUpperCase();
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;

/* ---------- Tabs ---------- */
const TABS = ['overview', 'list', 'settings'];
let tab = 'overview';
function setTab(name, { scroll = true } = {}) {
  tab = TABS.includes(name) ? name : 'overview';
  for (const t of TABS) $(`#view-${t}`).hidden = t !== tab;
  $$('[data-tab]').forEach(b => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('.fab').hidden = tab === 'settings';
  history.replaceState(null, '', tab === 'overview' ? location.pathname + location.search : '#' + tab);
  if (scroll) window.scrollTo(0, 0);
}

/* ---------- Render ---------- */
function emptyState() {
  return `<div class="card empty">
    <div class="art">${icon('repeat')}</div>
    <h2>No subscriptions yet</h2>
    <p>Add what you pay for regularly to see the cost per month and per year, and what renews next. Everything stays on this device.</p>
    <div class="btn-row">
      <button type="button" class="btn primary" data-action="add">${icon('plus')}Add a subscription</button>
      <button type="button" class="btn" data-action="examples">Try with examples</button>
    </div>
    <p class="hint small" style="margin:16px 0 0">Have a backup file? <a href="#settings" data-action="import">Import it</a></p>
  </div>`;
}

function upcomingItems() {
  const end = C.addDays(today, 30);
  const items = [];
  let due = 0, payments = 0;
  for (const s of state.subs) {
    if (!s.active) continue;
    const occ = C.occurrences(s, today, end);
    if (occ.length) {
      items.push({ date: occ[0], sub: s, kind: 'renew', count: occ.length });
      const amt = C.convert(s.price, s.currency, S().rates);
      if (Number.isFinite(amt)) { due += amt * occ.length; payments += occ.length; }
    }
    if (s.trialEnd && C.dayNum(s.trialEnd) >= C.dayNum(today) && C.dayNum(s.trialEnd) <= C.dayNum(end)) {
      items.push({ date: s.trialEnd, sub: s, kind: 'trial' });
    }
  }
  items.sort((a, b) => C.dayNum(a.date) - C.dayNum(b.date) || (a.kind === 'trial' ? -1 : 1));
  return { items, due, payments };
}

function renderOverview() {
  const has = state.subs.length > 0;
  $('#overview-empty').innerHTML = has ? '' : emptyState();
  $('#overview-content').hidden = !has;
  if (!has) return;

  const t = C.totals(state.subs, S());
  const up = upcomingItems();
  const top = state.subs.filter(s => s.active).map(s => ({ s, y: yearlyMain(s) })).filter(x => Number.isFinite(x.y)).sort((a, b) => b.y - a.y)[0];
  $('#totals').innerHTML = `
    <div><div class="lbl">Per month</div><div class="big">${esc(money(t.month))}</div><div class="sub">${plural(t.active, 'active subscription')}</div></div>
    <div><div class="lbl">Per year</div><div class="big">${esc(money(t.year))}</div><div class="sub">${t.paused ? `${t.paused} paused, not counted` : 'all active'}</div></div>
    <div class="foot">
      <span>Next 30 days: <strong>${esc(money(up.due))}</strong> in ${plural(up.payments, 'payment')}</span>
      ${top ? `<span>Most expensive: <strong>${esc(top.s.name)}</strong> ${esc(money(top.y / 12))}/mo</span>` : ''}
      ${t.missing.length ? `<span style="color:var(--danger)">No exchange rate for ${esc(t.missing.join(', '))}; not counted. Set it in Settings.</span>` : ''}
    </div>`;

  // Banners
  const banners = [];
  if (state.subs.some(s => s.example)) {
    banners.push(`<div class="banner"><span>These are example subscriptions, so you can see how it works.</span><button type="button" class="btn small" data-action="remove-examples">Remove examples</button></div>`);
  }
  const real = state.subs.filter(s => !s.example).length;
  const lb = S().lastBackup;
  const stale = !lb || C.daysBetween(lb.slice(0, 10), today) > 30;
  const snoozed = ui.nudgeHidden && C.daysBetween(ui.nudgeHidden, today) < 14;
  if (real >= 3 && stale && !snoozed) {
    banners.push(`<div class="banner warn"><span>${lb ? `Your last backup was ${esc(fmtDate(lb.slice(0, 10), { year: true }))}.` : 'You haven’t made a backup yet.'} This data lives only on this device.</span><span class="btn-row"><button type="button" class="btn small" data-action="later">Later</button><button type="button" class="btn small primary" data-action="backup">Export backup</button></span></div>`);
  }
  $('#banners').hidden = !banners.length;
  $('#banners').innerHTML = banners.join('');

  // Upcoming
  $('#upcoming-sum').textContent = up.payments ? `${money(up.due)} due` : '';
  $('#upcoming').innerHTML = up.items.length ? up.items.map(it => {
    const days = C.daysBetween(today, it.date);
    const soon = days <= 7;
    const s = it.sub;
    const what = it.kind === 'trial'
      ? `Free trial ends ${C.relDays(days)}`
      : `Renews ${C.relDays(days)}${it.count > 1 ? ` · ${it.count}× in 30 days` : ''}`;
    return `<li><button type="button" class="up-item${soon ? ' soon' : ''}" data-edit="${esc(s.id)}" aria-label="${esc(`${s.name}: ${what}, ${fmtDate(it.date)}`)}">
      <span class="datebox"><b>${C.parseISO(it.date).d}</b><span>${esc(monthShort(it.date))}</span></span>
      <span class="up-main"><span class="nm">${esc(s.name)}${it.kind === 'trial' ? '<span class="tag">Trial</span>' : ''}</span><span class="wh">${esc(what)}</span></span>
      <span class="up-amt">${esc(C.money(s.price, s.currency))}</span>
    </button></li>`;
  }).join('') : `<li class="hint" style="padding:8px 0">Nothing renews in the next 30 days.</li>`;

  // Breakdown
  const cats = Object.entries(t.byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!cats.length) { $('#breakdown').innerHTML = `<p class="hint" style="margin:0">No active subscriptions to break down.</p>`; return; }
  const max = cats[0][1];
  $('#breakdown').innerHTML = `
    <div class="stackbar" role="img" aria-label="${esc(cats.map(([id, v]) => `${catOf(id).name} ${Math.round(v / t.year * 100)}%`).join(', '))}">
      ${cats.map(([id, v]) => `<span style="flex:${v};background:${esc(catOf(id).color)}"></span>`).join('')}
    </div>
    ${cats.map(([id, v]) => {
      const c = catOf(id);
      return `<div class="bk-row">
        <span class="bk-dot" style="background:${esc(c.color)}"></span>
        <span class="bk-name">${esc(c.name)}</span>
        <span class="bk-amt">${esc(money(v / 12))}<small>${Math.round(v / t.year * 100)}%</small></span>
        <span class="bk-bar" aria-hidden="true"><span style="width:${(v / max * 100).toFixed(1)}%;background:${esc(c.color)}"></span></span>
      </div>`;
    }).join('')}`;
}

function renderFilters() {
  const sel = $('#f-cat');
  const counts = {};
  for (const s of state.subs) counts[s.category] = (counts[s.category] || 0) + 1;
  if (ui.cat !== 'all' && !S().categories.some(c => c.id === ui.cat)) ui.cat = 'all';
  sel.innerHTML = `<option value="all">All categories</option>` + S().categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${counts[c.id] ? ` (${counts[c.id]})` : ''}</option>`).join('');
  sel.value = ui.cat;
  $('#f-sort').value = ui.sort;
  $$('#f-status button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.status === ui.status)));
}

function renderList() {
  const has = state.subs.length > 0;
  $('#list-empty').innerHTML = has ? '' : emptyState();
  $('#list-content').hidden = !has;
  if (!has) return;
  renderFilters();

  const q = ui.q.trim().toLowerCase();
  let list = state.subs.filter(s =>
    (ui.cat === 'all' || s.category === ui.cat) &&
    (ui.status === 'all' || (ui.status === 'active') === s.active) &&
    (!q || [s.name, s.payment, catOf(s.category).name, s.url, s.currency].join(' ').toLowerCase().includes(q)));
  const cost = s => { const y = yearlyMain(s); return Number.isFinite(y) ? y : -1; };
  const sorters = {
    next: (a, b) => (b.active - a.active) || C.dayNum(a.next) - C.dayNum(b.next) || a.name.localeCompare(b.name),
    cost: (a, b) => cost(b) - cost(a) || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    added: (a, b) => b.created - a.created,
  };
  list.sort(sorters[ui.sort] || sorters.next);

  const shownMonth = list.filter(s => s.active).reduce((sum, s) => { const y = yearlyMain(s); return sum + (Number.isFinite(y) ? y / 12 : 0); }, 0);
  const filtered = list.length !== state.subs.length;
  $('#count-line').innerHTML = `<span>${filtered ? `${list.length} of ${state.subs.length}` : plural(list.length, 'subscription')}</span><span>${esc(money(shownMonth))}/mo${filtered ? ' shown' : ''}</span>`;

  if (!list.length) {
    $('#sub-list').innerHTML = `<li class="card empty" style="padding:24px"><p style="margin:0 auto 12px">Nothing matches these filters.</p><button type="button" class="btn small" data-action="clear-filters">Clear filters</button></li>`;
    return;
  }
  $('#sub-list').innerHTML = list.map(s => {
    const c = catOf(s.category);
    const days = C.daysBetween(today, s.next);
    const y = yearlyMain(s);
    const showConv = Number.isFinite(y) && (s.currency !== main() || s.cycle !== 'monthly');
    const meta = [showConv ? `≈ ${money(y / 12)}/mo` : '', c.name, s.payment].filter(Boolean).join(' · ');
    const when = !s.active ? 'Paused' : days <= 30 ? C.relDays(days) : fmtDate(s.next);
    const tags = (s.active && s.trialEnd && C.dayNum(s.trialEnd) >= C.dayNum(today) ? '<span class="tag">Trial</span>' : '');
    return `<li><button type="button" class="sub-row${s.active ? '' : ' is-paused'}" data-edit="${esc(s.id)}">
      <span class="avatar" style="--c:${esc(c.color)}" aria-hidden="true">${esc(initial(s.name))}</span>
      <span class="sub-main"><span class="nm">${esc(s.name)}${tags}</span><span class="meta">${esc(meta)}</span></span>
      <span class="sub-right"><span class="pr">${esc(C.money(s.price, s.currency))}<small> ${esc(cycleSuffix(s))}</small></span><span class="wh${s.active && days <= 7 ? ' soon' : ''}">${s.active ? `<span class="sr-only">Renews </span>` : ''}${esc(when)}</span></span>
    </button></li>`;
  }).join('');
}

function usedCurrencies() { return [...new Set(state.subs.map(s => s.currency))]; }
function allCurrencies() { return [...new Set([...C.CURRENCIES, ...usedCurrencies(), ...Object.keys(S().rates)])]; }
function fmtRate(v) { return v >= 100 ? String(+v.toFixed(2)) : String(+v.toPrecision(4)); }

function renderSettings() {
  const s = S();
  const lb = s.lastBackup;
  $('#last-backup').textContent = lb ? `Last backup: ${fmtDate(lb.slice(0, 10), { year: true })}.` : 'No backup yet.';
  $('#remind-days').value = String(s.reminderDays);
  if (!$('#remind-days').value) $('#remind-days').value = '3';
  $('#main-cur').innerHTML = allCurrencies().map(c => `<option value="${c}">${c}</option>`).join('');
  $('#main-cur').value = s.mainCurrency;
  $('#rates-updated').textContent = s.ratesUpdated ? `You last edited them ${fmtDate(s.ratesUpdated, { year: true })}.` : 'The defaults are approximate rates from late 2026.';

  const used = usedCurrencies().filter(c => c !== s.mainCurrency);
  const rest = allCurrencies().filter(c => c !== s.mainCurrency && !used.includes(c));
  const row = c => `<div class="rate-row">
      <label for="rate-${c}">1 ${c} =</label>
      <input id="rate-${c}" class="field" data-rate="${c}" type="text" inputmode="decimal" autocomplete="off" value="${esc(fmtRate(s.rates[c] ?? 0))}">
      <span class="unit" aria-hidden="true">${esc(s.mainCurrency)}</span>
    </div>`;
  $('#rates').innerHTML = used.length
    ? `<div class="label" style="margin:4px 0 2px">Used by your subscriptions</div>${used.map(row).join('')}`
    : `<p class="hint small" style="margin:0">All your subscriptions are in ${esc(s.mainCurrency)}.</p>`;
  $('#rates-rest').innerHTML = rest.map(row).join('');
  $('#rates-more').hidden = !rest.length;

  $('#cats').innerHTML = s.categories.map(c => {
    const n = state.subs.filter(x => x.category === c.id).length;
    return `<div class="cat-row" data-cat="${esc(c.id)}">
      <input type="color" value="${esc(c.color)}" aria-label="Colour for ${esc(c.name)}" data-cat-color>
      <input type="text" class="field" value="${esc(c.name)}" maxlength="30" aria-label="Category name${n ? `, used by ${n}` : ''}" data-cat-name autocomplete="off">
      ${c.id === 'other' ? '<span></span>' : `<button type="button" class="icon-btn plain" data-cat-del aria-label="Remove ${esc(c.name)}">${icon('trash')}</button>`}
    </div>`;
  }).join('');

  const choice = themeChoice();
  $$('#theme-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice)));
  $('#share-ics').hidden = !canShareFiles();
}

function renderAll() { renderOverview(); renderList(); renderSettings(); }

/* ---------- Theme ---------- */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function themeChoice() { const t = lsGet(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; }
function effectiveTheme() { const c = themeChoice(); return c === 'system' ? (darkMQ.matches ? 'dark' : 'light') : c; }
function applyTheme() {
  const c = themeChoice();
  if (c === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = c;
  const eff = effectiveTheme();
  const btn = $('#theme-btn');
  btn.innerHTML = icon(eff === 'dark' ? 'sun' : 'moon');
  btn.setAttribute('aria-label', eff === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  const bg = eff === 'dark' ? '#0d1210' : '#f5f7f6';
  $$('meta[name="theme-color"]').forEach(m => { if (c === 'system') m.content = m.media.includes('dark') ? '#0d1210' : '#f5f7f6'; else m.content = bg; });
  $$('#theme-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === c)));
}
function setTheme(c) { if (c === 'system') lsDel(THEME_KEY); else lsSet(THEME_KEY, c); applyTheme(); }
darkMQ.addEventListener?.('change', applyTheme);

/* ---------- Toast & confirm ---------- */
let toastTimer;
function toast(text, undo) {
  const el = $('#toast'), btn = $('#toast-btn');
  $('#toast-text').textContent = text;
  btn.hidden = !undo;
  btn.onclick = undo ? () => { undo(); hideToast(); } : null;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 7000 : 3200);
}
function hideToast() { $('#toast').hidden = true; }

function confirmDlg({ title = 'Are you sure?', text, ok = 'OK', danger = false, cancel = 'Cancel' }) {
  const d = $('#confirm-dlg');
  $('#cf-title').textContent = title;
  $('#cf-text').textContent = text;
  const yes = $('#cf-yes'), no = $('#cf-no');
  yes.textContent = ok;
  if (danger) yes.style.cssText = 'background:var(--danger);border-color:var(--danger);color:#fff'; else yes.style.cssText = '';
  no.hidden = cancel === null;
  no.textContent = cancel || '';
  return new Promise(resolve => {
    const done = v => { d.removeEventListener('close', onClose); yes.onclick = no.onclick = null; if (d.open) d.close(); resolve(v); };
    const onClose = () => done(false);
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    d.addEventListener('close', onClose);
    d.showModal();
    (danger ? no : yes).focus();
  });
}

/* ---------- Files ---------- */
function stampDate() { return today; }
function download(name, type, text) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.ics', { type: 'text/calendar' })] })); } catch (e) { return false; }
}
async function shareFile(name, type, text) {
  try { await navigator.share({ files: [new File([text], name, { type })], title: name }); }
  catch (e) { if (e?.name !== 'AbortError') download(name, type, text); }
}

function exportBackup() {
  const when = new Date();
  state.settings.lastBackup = today;
  const text = C.makeBackup(state.subs, state.settings, when);
  download(`subscriptions-backup-${stampDate()}.json`, 'application/json', text);
  save(); renderOverview(); renderSettings();
  toast('Backup exported. Keep the file somewhere safe.');
}

function exportCSV() {
  if (!state.subs.length) return toast('Nothing to export yet.');
  download(`subscriptions-${stampDate()}.csv`, 'text/csv;charset=utf-8', C.toCSV(state.subs, S()));
}

function icsFor(subs) { return C.toICS(subs, S()); }
function exportICS(share = false) {
  const active = state.subs.filter(s => s.active);
  if (!active.length) return toast('No active subscriptions to add.');
  const text = icsFor(active);
  if (share) shareFile('subscriptions.ics', 'text/calendar', text); else download('subscriptions.ics', 'text/calendar;charset=utf-8', text);
}

/* ---------- Import ---------- */
let pendingImport = null;
async function startImport(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return confirmDlg({ title: 'Can’t import', text: 'That file is too large to be a Subscription Tracker backup.', cancel: null });
  let parsed;
  try { parsed = C.parseBackup(await file.text()); }
  catch (e) { return confirmDlg({ title: 'Can’t import', text: e.message || 'This file couldn’t be read.', cancel: null }); }
  if (!parsed.subs.length) {
    return confirmDlg({ title: 'Nothing to import', text: parsed.errors.length ? `None of the ${parsed.errors.length} entries in this file could be read.` : 'This backup has no subscriptions in it.', cancel: null });
  }
  pendingImport = parsed;
  const existing = new Set(state.subs.map(s => s.id));
  const nNew = parsed.subs.filter(s => !existing.has(s.id)).length;
  const nUpd = parsed.subs.length - nNew;
  const body = $('#im-body');
  body.innerHTML = `
    <p style="margin:0 0 4px"><strong>${plural(parsed.subs.length, 'subscription')}</strong> in <span>${esc(file.name)}</span>.</p>
    <p class="hint" style="margin:0">${state.subs.length ? `${nNew} new, ${nUpd} already on this device.` : 'You have no subscriptions on this device yet.'}</p>
    ${parsed.errors.length ? `<p class="hint" style="margin:10px 0 0;color:var(--danger)">${plural(parsed.errors.length, 'entry', 'entries')} couldn’t be read and will be skipped:</p><ul class="errs">${parsed.errors.slice(0, 5).map(e => `<li>${esc(e)}</li>`).join('')}${parsed.errors.length > 5 ? `<li>…and ${parsed.errors.length - 5} more</li>` : ''}</ul>` : ''}
    <ul class="preview-list" aria-label="Subscriptions in the file">
      ${parsed.subs.map(s => `<li><span>${esc(s.name)} <span class="hint small">${esc(C.money(s.price, s.currency))} ${esc(cycleSuffix(s))}${s.active ? '' : ' · paused'}</span></span>${state.subs.length ? `<span class="st${existing.has(s.id) ? ' upd' : ''}">${existing.has(s.id) ? 'Update' : 'New'}</span>` : ''}</li>`).join('')}
    </ul>
    ${state.subs.length ? `<fieldset style="border:0;padding:0;margin:16px 0 0">
      <legend class="label">How should it be imported?</legend>
      <label class="radio"><input type="radio" name="im-mode" value="merge" checked><span><strong>Merge</strong><small>Add the new ones and update the ${nUpd} that match. Keeps everything else.</small></span></label>
      <label class="radio"><input type="radio" name="im-mode" value="replace"><span><strong>Replace everything</strong><small>Remove your current ${plural(state.subs.length, 'subscription')} and use only the backup.</small></span></label>
    </fieldset>` : ''}
    ${parsed.settings ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="im-settings" ${state.subs.length ? '' : 'checked'}>Also restore settings (currency, rates, categories, reminders)</label>` : ''}`;
  $('#import-dlg').showModal();
  $('#im-go').focus();
}

function applyImport() {
  const p = pendingImport;
  if (!p) return;
  const before = snapshot();
  const mode = $('input[name="im-mode"]:checked')?.value || 'replace';
  const withSettings = !!$('#im-settings')?.checked && p.settings;
  let settings = withSettings ? { ...p.settings, lastBackup: state.settings.lastBackup || p.settings.lastBackup } : { ...state.settings };
  const subs = mode === 'merge' ? C.mergeSubs(state.subs, p.subs).subs : p.subs;
  // Keep every category that a subscription still uses, from whichever side has it.
  const known = new Set(settings.categories.map(c => c.id));
  const pool = [...(p.settings?.categories || []), ...state.settings.categories];
  const cats = [...settings.categories];
  for (const s of subs) {
    if (known.has(s.category)) continue;
    const c = pool.find(x => x.id === s.category);
    if (c) { cats.splice(cats.length - 1, 0, c); known.add(c.id); } else s.category = 'other';
  }
  settings.categories = C.normalizeCategories(cats);
  // Rates for any currency that's new to this device.
  for (const s of subs) if (!(settings.rates[s.currency] > 0)) {
    const r = C.ratesFor(settings.mainCurrency)[s.currency];
    if (r > 0) settings.rates[s.currency] = r;
  }
  state = { subs: subs.map(s => C.advance(s, today)), settings };
  pendingImport = null;
  $('#import-dlg').close();
  save(); renderAll();
  toast(`Imported ${plural(p.subs.length, 'subscription')}.`, () => restore(before));
}

/* ---------- Editor ---------- */
let editing = null; // id or null
const ed = id => $('#ed-' + id);

function fillSelect(sel, options, value) {
  sel.innerHTML = options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  sel.value = value;
}

function openEditor(id) {
  const s = id ? state.subs.find(x => x.id === id) : null;
  editing = s ? s.id : null;
  $('#ed-title').textContent = s ? 'Edit subscription' : 'Add subscription';
  ed('name').value = s?.name || '';
  ed('price').value = s ? s.price.toFixed(2) : '';
  const curs = [...new Set([...allCurrencies(), s?.currency].filter(Boolean))];
  fillSelect(ed('cur'), curs.map(c => [c, c]), s?.currency || main());
  ed('cycle').value = s?.cycle || 'monthly';
  ed('every').value = s?.every || 2;
  ed('next').value = s?.next || today;
  fillSelect(ed('cat'), S().categories.map(c => [c.id, c.name]), s?.category || (ui.cat !== 'all' ? ui.cat : 'other'));
  ed('active').checked = s ? s.active : true;
  ed('trial').value = s?.trialEnd || '';
  ed('pay').value = s?.payment || '';
  ed('url').value = s?.url || '';
  ed('delete').hidden = !s;
  $('#ed-extra').hidden = !s;
  ed('open').hidden = !s?.url;
  if (s?.url) ed('open').href = s.url;
  for (const k of ['name', 'price', 'next']) { ed(k).removeAttribute('aria-invalid'); ed(k + '-err').hidden = true; }
  syncEditor();
  $('#editor').showModal();
  $('.dlg-body', $('#editor')).scrollTop = 0;
  if (!s) ed('name').focus(); else ed('name').focus({ preventScroll: true });
}

function editorDraft() {
  return { cycle: ed('cycle').value, every: Number(ed('every').value) || 1, next: ed('next').value };
}

function syncEditor() {
  const custom = ed('cycle').value === 'custom';
  $('#ed-every-wrap').hidden = !custom;
  $('#ed-cycle-row').style.gridTemplateColumns = custom ? '' : '1fr';
  ed('active-label').textContent = ed('active').checked ? 'Active' : 'Paused';
  ed('trial-clear').hidden = !ed('trial').value;
  const d = editorDraft();
  const hint = ed('next-hint');
  if (!C.isValidISO(d.next)) { hint.textContent = ''; return; }
  const orig = editing && state.subs.find(x => x.id === editing);
  const anchor = orig && orig.next === d.next ? orig.anchor : C.parseISO(d.next).d;
  const probe = { ...d, anchor };
  if (C.dayNum(d.next) < C.dayNum(today)) {
    hint.textContent = `That date has passed, so it will move to ${fmtDate(C.advance(probe, today).next, { year: true })}.`;
    return;
  }
  const n1 = C.nextAfter(probe, d.next), n2 = C.nextAfter(probe, n1);
  const days = C.daysBetween(today, d.next);
  hint.textContent = `${days <= 60 ? C.relDays(days)[0].toUpperCase() + C.relDays(days).slice(1) : fmtDate(d.next, { year: true })}, then ${fmtDate(n1, { year: true })} and ${fmtDate(n2, { year: true })}.`;
}

function fieldError(k, msg) {
  ed(k).setAttribute('aria-invalid', msg ? 'true' : 'false');
  const e = ed(k + '-err');
  e.textContent = msg || '';
  e.hidden = !msg;
}

function saveEditor() {
  const name = ed('name').value.trim();
  const price = C.parsePrice(ed('price').value);
  const next = ed('next').value;
  fieldError('name', name ? '' : 'Give it a name.');
  fieldError('price', Number.isFinite(price) ? '' : 'Enter a price, like 9.99.');
  fieldError('next', C.isValidISO(next) ? '' : 'Pick the next renewal date.');
  const urlIn = ed('url').value.trim();
  if (!name) return ed('name').focus();
  if (!Number.isFinite(price)) return ed('price').focus();
  if (!C.isValidISO(next)) return ed('next').focus();
  const orig = editing ? state.subs.find(x => x.id === editing) : null;
  const raw = {
    id: orig?.id,
    name, price,
    currency: ed('cur').value,
    cycle: ed('cycle').value,
    every: Number(ed('every').value) || 1,
    next,
    anchor: orig && orig.next === next && orig.cycle !== 'weekly' ? orig.anchor : C.parseISO(next).d,
    category: ed('cat').value,
    payment: ed('pay').value,
    url: urlIn,
    active: ed('active').checked,
    trialEnd: ed('trial').value,
    created: orig?.created,
  };
  const r = C.normalizeSub(raw, S().categories.map(c => c.id));
  if (r.error) return toast(r.error);
  const sub = C.advance(r.sub, today);
  if (!(S().rates[sub.currency] > 0)) { const v = C.ratesFor(main())[sub.currency]; if (v > 0) state.settings.rates[sub.currency] = v; }
  if (orig) state.subs = state.subs.map(x => x.id === orig.id ? sub : x);
  else state.subs.push(sub);
  save();
  $('#editor').close();
  renderAll();
  toast(orig ? `Saved ${sub.name}.` : `Added ${sub.name}.`);
}

function deleteSub(id) {
  const s = state.subs.find(x => x.id === id);
  if (!s) return;
  const before = snapshot();
  state.subs = state.subs.filter(x => x.id !== id);
  save(); renderAll();
  toast(`Deleted ${s.name}.`, () => restore(before));
}

/* ---------- Actions ---------- */
function addExamples() {
  const before = snapshot();
  state.subs.push(...C.exampleSubs(today));
  save(); renderAll();
  toast('Added example subscriptions.', () => restore(before));
}
function removeExamples() {
  const before = snapshot();
  const n = state.subs.filter(s => s.example).length;
  state.subs = state.subs.filter(s => !s.example);
  save(); renderAll();
  toast(`Removed ${plural(n, 'example')}.`, () => restore(before));
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-action],[data-edit],[data-tab],[data-close],[data-theme-choice],[data-status],[data-cat-del]');
  if (!t) return;
  if (t.dataset.tab) return setTab(t.dataset.tab);
  if (t.dataset.edit) return openEditor(t.dataset.edit);
  if (t.hasAttribute('data-close')) return t.closest('dialog').close();
  if (t.dataset.themeChoice) return setTheme(t.dataset.themeChoice);
  if (t.dataset.status) { ui.status = t.dataset.status; saveUI(); return renderList(); }
  if (t.hasAttribute('data-cat-del')) return deleteCategory(t.closest('[data-cat]').dataset.cat);
  switch (t.dataset.action) {
    case 'add': return openEditor(null);
    case 'examples': return addExamples();
    case 'remove-examples': return removeExamples();
    case 'backup': return exportBackup();
    case 'later': ui.nudgeHidden = today; saveUI(); return renderOverview();
    case 'import': e.preventDefault(); return $('#import-file').click();
    case 'clear-filters': ui.q = ''; $('#q').value = ''; ui.cat = 'all'; ui.status = 'all'; saveUI(); return renderList();
  }
});

$('#theme-btn').addEventListener('click', () => setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark'));

// List filters
$('#q').addEventListener('input', e => { ui.q = e.target.value; renderList(); });
$('#f-cat').addEventListener('change', e => { ui.cat = e.target.value; saveUI(); renderList(); });
$('#f-sort').addEventListener('change', e => { ui.sort = e.target.value; saveUI(); renderList(); });

// Editor
$('#ed-form').addEventListener('submit', e => { e.preventDefault(); saveEditor(); });
['cycle', 'every', 'next', 'active', 'trial'].forEach(k => { ed(k).addEventListener('input', syncEditor); ed(k).addEventListener('change', syncEditor); });
ed('trial-clear').addEventListener('click', () => { ed('trial').value = ''; syncEditor(); ed('trial').focus(); });
ed('delete').addEventListener('click', async () => {
  const s = state.subs.find(x => x.id === editing);
  if (!s) return;
  $('#editor').close();
  deleteSub(s.id);
});
ed('ics').addEventListener('click', () => {
  const s = state.subs.find(x => x.id === editing);
  if (!s) return;
  const text = icsFor([{ ...s, active: true }]);
  const name = `${s.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'subscription'}.ics`;
  if (canShareFiles() && matchMedia('(pointer: coarse)').matches) shareFile(name, 'text/calendar', text); else download(name, 'text/calendar;charset=utf-8', text);
});
ed('price').addEventListener('input', () => { if (ed('price').getAttribute('aria-invalid') === 'true' && Number.isFinite(C.parsePrice(ed('price').value))) fieldError('price', ''); });
ed('name').addEventListener('input', () => { if (ed('name').value.trim()) fieldError('name', ''); });

// Close dialogs by clicking the backdrop (not the editor, so a stray tap doesn't lose typing)
for (const id of ['import-dlg', 'confirm-dlg']) {
  $('#' + id).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
}

// Settings: backup & calendar
$('#export-json').addEventListener('click', exportBackup);
$('#import-json').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; startImport(f); });
$('#im-go').addEventListener('click', applyImport);
$('#import-dlg').addEventListener('close', () => { pendingImport = null; });
$('#export-csv').addEventListener('click', exportCSV);
$('#export-ics').addEventListener('click', () => exportICS(false));
$('#share-ics').addEventListener('click', () => exportICS(true));
$('#remind-days').addEventListener('change', e => { state.settings.reminderDays = Number(e.target.value); save(); });

// Settings: currency
$('#main-cur').addEventListener('change', e => {
  const cur = e.target.value;
  state.settings.rates = C.rebaseRates(state.settings.rates, cur);
  if (!(state.settings.rates[cur] > 0)) state.settings.rates = C.ratesFor(cur);
  state.settings.mainCurrency = cur;
  save(); renderAll();
  toast(`Totals now in ${cur}.`);
});
$('#view-settings').addEventListener('input', e => {
  const cur = e.target.dataset.rate;
  if (cur) {
    const v = C.parsePrice(e.target.value);
    const ok = Number.isFinite(v) && v > 0;
    e.target.setAttribute('aria-invalid', String(!ok));
    if (ok) { state.settings.rates[cur] = v; state.settings.ratesUpdated = today; save(); renderOverview(); renderList(); }
    return;
  }
  const row = e.target.closest('[data-cat]');
  if (row) {
    const c = state.settings.categories.find(x => x.id === row.dataset.cat);
    if (!c) return;
    if (e.target.hasAttribute('data-cat-color')) c.color = e.target.value;
    if (e.target.hasAttribute('data-cat-name')) { const n = e.target.value.trim(); if (n) c.name = n.slice(0, 30); }
    save(); renderOverview(); renderList();
  }
});
$('#view-settings').addEventListener('focusout', e => {
  if (e.target.dataset.rate) e.target.value = fmtRate(S().rates[e.target.dataset.rate]), e.target.removeAttribute('aria-invalid');
  if (e.target.hasAttribute('data-cat-name') && !e.target.value.trim()) e.target.value = catOf(e.target.closest('[data-cat]').dataset.cat).name;
});
$('#rates-reset').addEventListener('click', async () => {
  if (!await confirmDlg({ title: 'Reset exchange rates?', text: `Your edited rates will be replaced with the built-in approximate rates for ${main()}.`, ok: 'Reset' })) return;
  state.settings.rates = C.ratesFor(main());
  state.settings.ratesUpdated = '';
  save(); renderAll();
});

// Settings: categories
$('#cat-add').addEventListener('click', () => {
  const cats = state.settings.categories;
  const used = new Set(cats.map(c => c.color));
  const color = C.CATEGORY_COLORS.find(c => !used.has(c)) || C.CATEGORY_COLORS[cats.length % C.CATEGORY_COLORS.length];
  const id = 'c-' + Math.random().toString(36).slice(2, 8);
  cats.splice(cats.length - 1, 0, { id, name: 'New category', color }); // keep Other last
  save(); renderAll();
  const input = $(`[data-cat="${id}"] [data-cat-name]`);
  input.focus(); input.select();
});
async function deleteCategory(id) {
  if (id === 'other') return;
  const c = catOf(id);
  const n = state.subs.filter(s => s.category === id).length;
  if (n && !await confirmDlg({ title: `Remove ${c.name}?`, text: `${plural(n, 'subscription')} in ${c.name} will move to Other.`, ok: 'Remove' })) return;
  state.subs = state.subs.map(s => s.category === id ? { ...s, category: 'other' } : s);
  state.settings.categories = state.settings.categories.filter(x => x.id !== id);
  if (ui.cat === id) ui.cat = 'all';
  save(); renderAll();
}

// Settings: data
$('#load-examples').addEventListener('click', () => { addExamples(); setTab('overview'); });
$('#wipe').addEventListener('click', async () => {
  const n = state.subs.length;
  if (!await confirmDlg({ title: 'Delete everything?', text: `This removes ${plural(n, 'subscription')} and resets all settings on this device. Export a backup first if you might want them back.`, ok: 'Delete everything', danger: true })) return;
  const before = snapshot();
  state = { subs: [], settings: C.defaultSettings() };
  save(); renderAll(); setTab('overview');
  toast('Everything deleted.', () => restore(before));
});

/* ---------- Day changes ---------- */
function checkDay() {
  const t = C.todayISO();
  if (t === today) return;
  today = t;
  autoAdvance();
  renderAll();
}
function scheduleMidnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => { checkDay(); scheduleMidnight(); }, Math.min(next - now, 2 ** 31 - 1));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h === 'add') openEditor(null); else setTab(h); });
window.addEventListener('storage', e => { if (e.key === KEY) { load(); autoAdvance(); renderAll(); } });

/* ---------- Drive sync (Tuna Sync) ---------- */
function registerSync() {
  const ts = window.TunaSync;
  if (!ts || !ts.register) return;
  ts.register({
    app: 'subscription-tracker', title: 'Subscription Tracker', schemaVersion: C.DATA_VERSION,
    // Same shape as the manual backup file (minus its export timestamp), so both go through C.parseBackup.
    exportData: () => JSON.parse(JSON.stringify(C.backupObject(state.subs, state.settings))),
    importData: (d) => {
      let subs = [], settings = C.defaultSettings();
      if (d) {
        const p = C.parseBackup(JSON.stringify(d));
        subs = p.subs.map(s => C.advance(s, today));
        settings = p.settings || settings;
      }
      state = { subs, settings };
      persist();
      // The data under the screen was replaced: close anything that was editing the old copy and drop the old undo.
      hideToast();
      if ($('#editor').open) $('#editor').close();
      if ($('#import-dlg').open) $('#import-dlg').close();
      pendingImport = null;
      if (ui.cat !== 'all' && !settings.categories.some(c => c.id === ui.cat)) { ui.cat = 'all'; saveUI(); }
      renderAll();
    },
    clearData: () => { state = { subs: [], settings: C.defaultSettings() }; persist(); hideToast(); renderAll(); },
    isEmpty: (d) => !d || !Array.isArray(d.subscriptions) || d.subscriptions.length === 0,
    summarize: (d) => {
      const n = (d.subscriptions || []).length;
      const active = (d.subscriptions || []).filter(s => s.active).length;
      return `${plural(n, 'subscription')}${n && active !== n ? ` (${active} active)` : ''}`;
    },
  });
}

/* ---------- Start ---------- */
load();
autoAdvance();
applyTheme();
renderAll();
const startHash = location.hash.slice(1);
setTab(startHash === 'add' ? 'overview' : startHash, { scroll: false });
if (startHash === 'add') openEditor(null); // home-screen shortcut
scheduleMidnight();
registerSync();
$('#ics-note').textContent = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'On iPhone, open the downloaded file (or use Share → Calendar) and tap "Add All".' : 'Open the downloaded file to add it to your calendar app.';

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
