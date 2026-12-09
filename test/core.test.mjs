// Run: node test/core.test.mjs
import assert from 'node:assert/strict';
import * as C from '../core.js';

let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } };
const sub = (o) => C.normalizeSub({ name: 'X', price: 10, currency: 'EUR', cycle: 'monthly', next: '2026-01-31', ...o }).sub;
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg || ''} ${a} ≠ ${b}`);

/* Dates */
t('daysInMonth incl. leap years', () => {
  assert.equal(C.daysInMonth(2024, 2), 29);
  assert.equal(C.daysInMonth(2025, 2), 28);
  assert.equal(C.daysInMonth(2000, 2), 29);
  assert.equal(C.daysInMonth(1900, 2), 28);
  assert.equal(C.daysInMonth(2026, 4), 30);
});
t('isValidISO', () => {
  assert.ok(C.isValidISO('2024-02-29'));
  assert.ok(!C.isValidISO('2025-02-29'));
  assert.ok(!C.isValidISO('2025-13-01'));
  assert.ok(!C.isValidISO('2025-1-01'));
  assert.ok(!C.isValidISO(null));
});
t('month-end anchor: 31 Jan → 28 Feb → 31 Mar → 30 Apr', () => {
  const s = sub({ next: '2027-01-31' });
  assert.equal(s.anchor, 31);
  const feb = C.nextAfter(s, s.next); assert.equal(feb, '2027-02-28');
  const mar = C.nextAfter(s, feb); assert.equal(mar, '2027-03-31');
  assert.equal(C.nextAfter(s, mar), '2027-04-30');
});
t('month-end anchor in a leap year: 31 Jan 2028 → 29 Feb → 31 Mar', () => {
  const s = sub({ next: '2028-01-31' });
  assert.equal(C.nextAfter(s, '2028-01-31'), '2028-02-29');
  assert.equal(C.nextAfter(s, '2028-02-29'), '2028-03-31');
});
t('yearly 29 Feb → 28 Feb in common years → 29 Feb again in 2028', () => {
  const s = sub({ cycle: 'yearly', next: '2024-02-29' });
  assert.equal(C.advance(s, '2024-03-01').next, '2025-02-28');
  assert.equal(C.advance(s, '2027-03-01').next, '2028-02-29');
});
t('quarterly from 30 Nov keeps the 30th / end of Feb', () => {
  const s = sub({ cycle: 'quarterly', next: '2026-11-30' });
  assert.equal(C.nextAfter(s, '2026-11-30'), '2027-02-28');
  assert.equal(C.nextAfter(s, '2027-02-28'), '2027-05-30');
});
t('every 2 months', () => {
  const s = sub({ cycle: 'custom', every: 2, next: '2026-12-31' });
  assert.equal(C.nextAfter(s, '2026-12-31'), '2027-02-28');
  assert.equal(C.nextAfter(s, '2027-02-28'), '2027-04-30');
});
t('weekly crosses month and year, and DST', () => {
  const s = sub({ cycle: 'weekly', next: '2026-12-29' });
  assert.equal(C.nextAfter(s, '2026-12-29'), '2027-01-05');
  assert.equal(C.addDays('2027-03-26', 7), '2027-04-02'); // around the EU DST switch
});
t('advance: past date moves to first date ≥ today; today stays', () => {
  const s = sub({ next: '2026-01-31' });
  assert.equal(C.advance(s, '2026-12-03').next, '2026-12-31');
  assert.equal(C.advance(s, '2026-03-31').next, '2026-03-31');
  assert.equal(C.advance(s, '2026-03-01').next, '2026-03-31');
  const same = sub({ next: '2027-01-01' });
  assert.equal(C.advance(same, '2026-12-03'), same, 'future date unchanged (same object)');
});
t('advance over many years with a weekly cycle', () => {
  const s = sub({ cycle: 'weekly', next: '2020-01-06' });
  const r = C.advance(s, '2026-12-03').next;
  assert.ok(C.dayNum(r) >= C.dayNum('2026-12-03') && C.daysBetween('2026-12-03', r) < 7);
  assert.equal(C.daysBetween('2020-01-06', r) % 7, 0);
});
t('occurrences within 30 days', () => {
  const w = sub({ cycle: 'weekly', next: '2026-12-05' });
  assert.deepEqual(C.occurrences(w, '2026-12-03', '2027-01-02'), ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26', '2027-01-02']);
  const m = sub({ next: '2026-12-31' });
  assert.deepEqual(C.occurrences(m, '2026-12-03', '2027-01-02'), ['2026-12-31']);
});
t('relDays labels', () => {
  assert.equal(C.relDays(0), 'today');
  assert.equal(C.relDays(1), 'tomorrow');
  assert.equal(C.relDays(3), 'in 3 days');
});

/* Money */
t('parsePrice', () => {
  assert.equal(C.parsePrice('12.99'), 12.99);
  assert.equal(C.parsePrice('12,99'), 12.99);
  assert.equal(C.parsePrice('1.299,00'), 1299);
  assert.equal(C.parsePrice('1,299.50'), 1299.5);
  assert.equal(C.parsePrice('€ 9'), 9);
  assert.equal(C.parsePrice('1.000.000'), 1000000);
  assert.ok(Number.isNaN(C.parsePrice('')));
  assert.ok(Number.isNaN(C.parsePrice('-3')));
  assert.ok(Number.isNaN(C.parsePrice('abc')));
});
t('per-year amounts for every cycle', () => {
  near(C.perYear(sub({ cycle: 'weekly', price: 5 })), 260);
  near(C.perYear(sub({ cycle: 'monthly', price: 10 })), 120);
  near(C.perYear(sub({ cycle: 'quarterly', price: 30 })), 120);
  near(C.perYear(sub({ cycle: 'yearly', price: 99 })), 99);
  near(C.perYear(sub({ cycle: 'custom', every: 6, price: 60 })), 120);
  near(C.perMonth(sub({ cycle: 'yearly', price: 120 })), 10);
});
t('totals across cycles and currencies; paused excluded', () => {
  const settings = C.defaultSettings();
  settings.rates = { ...settings.rates, USD: 0.9, GBP: 1.2 };
  const subs = [
    sub({ price: 10, currency: 'EUR', cycle: 'monthly', category: 'streaming' }),   // 120 €/yr
    sub({ price: 10, currency: 'USD', cycle: 'monthly', category: 'software' }),    // 108
    sub({ price: 100, currency: 'GBP', cycle: 'yearly', category: 'news' }),        // 120
    sub({ price: 3, currency: 'EUR', cycle: 'weekly', category: 'fitness' }),       // 156
    sub({ price: 30, currency: 'EUR', cycle: 'quarterly', category: 'cloud' }),     // 120
    sub({ price: 12, currency: 'USD', cycle: 'custom', every: 2, category: 'other' }), // 6*12*0.9 = 64.8
    sub({ price: 999, currency: 'EUR', cycle: 'monthly', active: false }),          // paused
  ];
  const r = C.totals(subs, settings);
  near(r.year, 120 + 108 + 120 + 156 + 120 + 64.8);
  near(r.month, r.year / 12);
  assert.equal(r.active, 6);
  assert.equal(r.paused, 1);
  near(r.byCat.software, 108);
  assert.equal(r.byCat.music, undefined);
});
t('rebase rates when main currency changes', () => {
  const usd = C.rebaseRates({ EUR: 1, USD: 0.8, GBP: 1.2 }, 'USD');
  near(usd.EUR, 1.25); near(usd.GBP, 1.5); assert.equal(usd.USD, 1);
  // A conversion gives the same real value either way: 10 GBP = 12 EUR = 15 USD.
  near(C.convert(10, 'GBP', usd), 15);
});

/* Validation */
t('normalizeSub rejects bad rows and cleans the rest', () => {
  assert.ok(C.normalizeSub({ price: 1, cycle: 'monthly', next: '2026-01-01' }).error);
  assert.ok(C.normalizeSub({ name: 'a', price: 'x', cycle: 'monthly', next: '2026-01-01' }).error);
  assert.ok(C.normalizeSub({ name: 'a', price: 1, cycle: 'daily', next: '2026-01-01' }).error);
  assert.ok(C.normalizeSub({ name: 'a', price: 1, cycle: 'monthly', next: '2026-02-30' }).error);
  const s = C.normalizeSub({ name: '  Foo ', price: '4,5', cycle: 'monthly', next: '2026-01-01', category: 'nope', url: 'javascript:alert(1)', currency: 'usd' }).sub;
  assert.equal(s.name, 'Foo'); assert.equal(s.price, 4.5); assert.equal(s.category, 'other');
  assert.equal(s.url, ''); assert.equal(s.currency, 'USD'); assert.equal(s.active, true);
  assert.equal(C.normalizeSub({ name: 'a', price: 1, cycle: 'monthly', next: '2026-01-01', url: 'example.com' }).sub.url, 'https://example.com/');
});

/* Backup round trip */
t('backup → parse round trip is lossless', () => {
  const settings = C.defaultSettings();
  settings.mainCurrency = 'GBP'; settings.rates = C.ratesFor('GBP'); settings.reminderDays = 5;
  settings.categories.push({ id: 'games', name: 'Games', color: '#123456' });
  const subs = C.exampleSubs('2026-12-03').map(s => C.normalizeSub(s, settings.categories.map(c => c.id)).sub);
  subs[0].category = 'games';
  const text = C.makeBackup(subs, settings);
  const back = C.parseBackup(text);
  assert.deepEqual(back.subs, subs);
  assert.deepEqual(back.settings, settings);
  assert.deepEqual(back.errors, []);
});
t('parseBackup rejects junk and reports bad rows', () => {
  assert.throws(() => C.parseBackup('nope'), /not valid JSON/);
  assert.throws(() => C.parseBackup('{"a":1}'), /No subscriptions/);
  assert.throws(() => C.parseBackup('{"app":"other","subscriptions":[]}'), /not Subscription Tracker/);
  const r = C.parseBackup(JSON.stringify({ app: 'subscription-tracker', version: 1, subscriptions: [
    { id: 'a', name: 'Ok', price: 1, cycle: 'monthly', next: '2026-01-01' },
    { id: 'a', name: 'Dup id', price: 1, cycle: 'yearly', next: '2026-01-01' },
    { name: 'Bad', price: 1, cycle: 'monthly', next: 'soon' },
  ] }));
  assert.equal(r.subs.length, 2);
  assert.notEqual(r.subs[0].id, r.subs[1].id);
  assert.equal(r.errors.length, 1);
});
t('merge replaces same id and adds new ones', () => {
  const a = sub({ id: 'a', name: 'A' }), b = sub({ id: 'b', name: 'B' });
  const r = C.mergeSubs([a, b], [{ ...a, name: 'A2' }, sub({ id: 'c', name: 'C' })]);
  assert.equal(r.subs.length, 3); assert.equal(r.added, 1); assert.equal(r.updated, 1);
  assert.equal(r.subs.find(s => s.id === 'a').name, 'A2');
});

/* CSV */
t('CSV escapes quotes, commas and formula prefixes', () => {
  const s = C.defaultSettings();
  const csv = C.toCSV([sub({ name: 'He said "hi", ok', price: 5 }), sub({ name: '=HYPERLINK("x")' })], s);
  assert.ok(csv.startsWith('﻿Name,Price'));
  assert.ok(csv.includes('"He said ""hi"", ok"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.equal(csv.trim().split('\r\n').length, 3);
});

/* ICS */
t('RRULEs for every cycle and month-end edge', () => {
  assert.equal(C.rrule(sub({ cycle: 'weekly', next: '2026-12-07' })), 'FREQ=WEEKLY');
  assert.equal(C.rrule(sub({ next: '2026-12-15' })), 'FREQ=MONTHLY');
  assert.equal(C.rrule(sub({ next: '2027-01-31' })), 'FREQ=MONTHLY;BYMONTHDAY=-1');
  assert.equal(C.rrule(sub({ next: '2027-02-28', anchor: 31 })), 'FREQ=MONTHLY;BYMONTHDAY=-1');
  assert.equal(C.rrule(sub({ next: '2027-01-30' })), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
  assert.equal(C.rrule(sub({ next: '2027-01-29' })), 'FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1');
  assert.equal(C.rrule(sub({ cycle: 'quarterly', next: '2027-01-15' })), 'FREQ=MONTHLY;INTERVAL=3');
  assert.equal(C.rrule(sub({ cycle: 'custom', every: 6, next: '2027-01-15' })), 'FREQ=MONTHLY;INTERVAL=6');
  assert.equal(C.rrule(sub({ cycle: 'yearly', next: '2027-06-01' })), 'FREQ=YEARLY');
  assert.equal(C.rrule(sub({ cycle: 'yearly', next: '2028-02-29' })), 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1');
});
t('ICS document structure', () => {
  const settings = C.defaultSettings();
  const now = new Date('2026-12-03T10:00:00Z');
  const subs = [
    sub({ id: 'n1', name: 'Netflix; Premium, 4K', price: 13.99, next: '2026-12-07', url: 'https://netflix.com', trialEnd: '2026-12-05' }),
    sub({ id: 'p1', name: 'Paused one', active: false }),
  ];
  const ics = C.toICS(subs, settings, now);
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'only CRLF line endings');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2, 'renewal + trial, paused skipped');
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261207'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261208'));
  assert.ok(ics.includes('RRULE:FREQ=MONTHLY'));
  assert.ok(ics.includes('TRIGGER:-P2DT15H'), '09:00 three days before');
  assert.ok(ics.includes('DTSTAMP:20261203T100000Z'));
  assert.ok(ics.includes('SUMMARY:Netflix\\; Premium\\, 4K renews (€13.99)'));
  assert.ok(ics.includes('UID:n1@subscription-tracker'));
  assert.ok(!ics.includes('Paused one'));
  for (const l of lines) assert.ok(new TextEncoder().encode(l).length <= 75, 'folded: ' + l);
  // BEGIN/END balance
  for (const k of ['VCALENDAR', 'VEVENT', 'VALARM']) assert.equal(ics.split(`BEGIN:${k}`).length, ics.split(`END:${k}`).length);
});
t('ICS alarm variants', () => {
  const s = C.defaultSettings();
  s.reminderDays = 1;
  assert.ok(C.toICS([sub({})], s).includes('TRIGGER:-PT15H'));
  s.reminderDays = 0;
  assert.ok(!C.toICS([sub({})], s).includes('VALARM'));
});
t('icsFold keeps multi-byte characters whole', () => {
  const long = 'DESCRIPTION:' + '€'.repeat(60);
  const folded = C.icsFold(long);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  assert.equal(parts.map((p, i) => i ? p.slice(1) : p).join(''), long);
  for (const p of parts) assert.ok(new TextEncoder().encode(p).length <= 75);
});

/* Drive sync shares the manual backup's format and validator */
t('backupObject: no time-dependent fields; Drive copy round-trips through parseBackup unchanged', () => {
  const settings = C.defaultSettings(); settings.mainCurrency = 'USD'; settings.rates = C.ratesFor('USD'); settings.lastBackup = '2026-12-01';
  const subs = C.exampleSubs('2026-12-09').map(s => C.advance(s, '2026-12-09'));
  const o = C.backupObject(subs, settings);
  assert.ok(!('exported' in o));
  assert.deepEqual(JSON.parse(JSON.stringify(o)), o);
  const p = C.parseBackup(JSON.stringify(o));
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.subs, subs);
  assert.deepEqual(p.settings, settings);
  assert.deepEqual(C.backupObject(p.subs, p.settings), o, 'export → import → export is identical');
  const file = JSON.parse(C.makeBackup(subs, settings, new Date('2026-12-09T10:00:00Z')));
  assert.equal(file.exported, '2026-12-09T10:00:00.000Z');
  delete file.exported;
  assert.deepEqual(file, o, 'manual backup file = Drive copy + export time');
});

console.log(`${passed} tests passed${process.exitCode ? ', some failed' : ''}`);
