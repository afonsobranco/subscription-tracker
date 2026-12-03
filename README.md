# Subscription Tracker

**Live:** https://afonsobranco.github.io/subscription-tracker/

A small, private web app for keeping track of recurring subscriptions. Everything is stored on your device; there are no accounts and no network calls.

- **Subscriptions:** name, price, currency, billing cycle (weekly, monthly, quarterly, yearly or every N months), next renewal, category, payment method or note, website, active/paused, and an optional free-trial end date.
- **Totals:** what you pay per month and per year in your main currency. Other currencies are converted with a rate table you edit yourself. Paused subscriptions aren't counted.
- **Next 30 days:** upcoming renewals and trial endings with "in 3 days" labels. Anything within a week is highlighted.
- **By category:** a breakdown bar with each category's share. The list can be sorted by next renewal, most expensive, name or date added, and filtered by search, category and status.
- **Auto-advance:** once a renewal date passes it moves to the next cycle. Month-end dates stay on the month's last day (31 Jan → 28/29 Feb → 31 Mar), including leap years.
- **Calendar reminders:** export one or all subscriptions as an `.ics` file with recurring events and an alert 1–7 days before (09:00). Trial endings get their own event. Re-importing updates events rather than duplicating them (stable UIDs).
- **Backup:** JSON export/import (validated, with a preview and a choice to merge or replace, plus undo) and a CSV export.
- Installable PWA that works offline; light and dark mode (follows the system, with a toggle); made for phones first.

Data lives in `localStorage` under keys prefixed `subscription-tracker-` (the origin is shared with other tools on afonsobranco.github.io).

## Files

| File | What it does |
|------|--------------|
| `index.html` | Markup and styles |
| `core.js` | Date maths, totals, currency conversion, validation, backup, CSV and iCalendar (no DOM) |
| `app.js` | UI and storage |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |
| `test/core.test.mjs` | Tests for `core.js`: run `node test/core.test.mjs` |

No dependencies and no build step. To run it locally, serve the folder with any static server and open it.
