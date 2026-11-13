# catdoit

A small desktop todo box for Windows, built with Electron. It sits on your desktop with a pixel cat on top, and comes with a
month calendar that shows your Google Calendar events (read-only) and an Eisenhower matrix for prioritising tasks.

All data stays on your computer. The app never writes anything back to Google.

## Quick start

Requires Node.js and npm (developed and tested with Node 22 on Windows 11).

```bash
npm install
npm start
```

| Command | What it does |
|---|---|
| `npm start` | Run the app from source |
| `npm run restart` | Run and replace an already-running copy (use this after editing code) |
| `npm run pack` | Build an unpacked app into `dist/win-unpacked/` (quick check, no installer) |
| `npm run dist` | Build the Windows installer into `dist/` |
| `npm test` | Run the automated tests (`node --test`) |
| `npm run icon` | Regenerate `icon.png` from the pixel art in `tools/make-icon.js` |

Only one copy can run at a time (single-instance lock). Starting a second copy with plain `npm start` just brings the first one
forward, so it keeps running the old code. Use `npm run restart`, which makes the old copy quit first.

The installer is not code-signed, so Windows SmartScreen may warn on first run ("More info" → "Run anyway").
Installed and source builds share the same data folder and lock, so they cannot run at the same time.

## How it works

The app has three windows and one background process:

- **Widget** (`index.html`): the small always-available todo box. Closing it only hides it.
- **Calendar** (`calendar.html`) and **Matrix** (`matrix.html`): one shared window that switches between the two pages.
  It is created on demand and destroyed when closed.
- **Main process** (`main.js`): owns the windows, the tray icon, the `Ctrl+Shift+T` shortcut, reminders and all file access.

The pages never touch the disk or the network. They call the main process through a small API exposed in `preload.js`
(`contextIsolation` on, `nodeIntegration` off, a Content-Security-Policy on every page).

**Tray behaviour.** Like a chat app, closing the box does not quit. The app keeps running in the system tray so reminders and
calendar refreshes continue. Quit from the tray menu (right-click the icon → Quit).

**Windows stay in sync.** Every page saves through the main process, which broadcasts `todos:changed` to the other windows.

### Data

Everything is one JSON file in the user's app-data folder, outside the project:

```
%APPDATA%\todo-widget\
├── data.json                 todos, notes, settings, calendar cache
├── backups\data-YYYY-MM-DD.json    one backup per day, newest 7 kept
└── data.corrupt-<time>.json  only if data.json was unreadable (newest 3 kept)
```

The folder is named `todo-widget` for historical reasons and is set explicitly in `main.js` (`app.setPath('userData', ...)`),
so renaming the app does not move it. Do not change it lightly: the Google calendar link is encrypted with a key stored in
this folder, so a new folder would lose the saved link and all existing data unless migrated.

`store.js` makes this safe: writes go to a temp file that is then renamed over `data.json`; the first save of each day copies
the current file to `backups/`; if `data.json` exists but cannot be parsed it is set aside as `data.corrupt-*.json`, the newest
readable backup is restored and the user gets a notification.

A todo looks like:

```js
{ id, text, done, doneAt, deadline /* 'YYYY-MM-DD' | null */, time /* 'HH:MM' | undefined */, quadrant /* 'q1'..'q4' | null */ }
```

Finished todos are deleted automatically 30 days after their deadline (or after completion if they have none). Notes are one string per day (max 2000 characters).

### Google Calendar sync (`gcal.js`)

Uses the calendar's **secret iCal address** (Google Calendar → Settings → your calendar → Integrate calendar), so no OAuth
or Google login is involved.

- The link is stored encrypted with Electron `safeStorage` (tied to the Windows account) and is never sent to the pages or logged.
- Events from 90 days back to 400 days ahead are cached in `data.json`. Recurring events are expanded (max 800 instances each).
- Refresh every 2 hours (30 minutes after a failure), skipped while the computer is idle for 15 minutes, with a catch-up on
  resume/unlock. The file is downloaded each time but only parsed when its content changed (Google adds a changing `DTSTAMP`
  to every event, so those lines are excluded from the fingerprint) or when the last parse is older than a day.
- Files above 50 MB are refused. A failed refresh keeps the old events and shows one desktop notification per new error.
- A public Thai holiday calendar is loaded the same way and can be switched off in the Sync dialog.

### Colours and feedback

- Each task row shows a stripe coloured by its deadline (overdue, today, tomorrow, within a week, later) and, if it was
  placed in a matrix box, that box's pastel tint. `shared.js` decides the classes, `colors.css` defines the colours.
- Ticking a task shows a short celebration (coloured dots, `toggleDone` in `shared.js`) and makes the cat hop and speak.
  `main.js` detects newly finished tasks in `todos:save`, so the cat reacts whichever window ticked the task.
- Small interactions, all event-driven so nothing animates while the app is idle: new rows slide in, quick deadline buttons
  (Today / Tomorrow / Next week) appear under the widget input while typing, a task can be dragged onto a day in the Calendar
  to move its deadline (also from the "No deadline" list), and cards pop into place when dropped in a Matrix box. They are
  switched off when Windows is set to reduce motion.
- Thai text uses IBM Plex Sans Thai (bundled, SIL Open Font License, see `fonts/OFL-IBMPlexSansThai.txt`); Latin text and digits use Inter.
- The widget has selectable themes (`theme.css`, tray menu → Theme, default Cream). Calendar and Matrix use the Cream look
  from `tabs.css`, with a faint paw-print background drawn from one small repeated tile (`paws.svg`; data: URIs are blocked by the pages' Content-Security-Policy).

### Reminders

Checked every minute, sent at most once per day: a "due today / overdue" summary after 08:30 and a "due tomorrow" summary
after 18:00. They only cover todos with a deadline, not Google events.

## Project structure

```
main.js        main process: windows, tray, shortcut, reminders, IPC
store.js       safe read/write of data.json, daily backups, recovery
gcal.js        Google Calendar (iCal) sync and per-day notes
preload.js     the API exposed to the pages (window.api)

index.html     widget page          renderer.js  widget logic
cat.js         the pixel cat        theme.css, theme.js   colour themes
calendar.html  calendar page        calendar.js  month grid, side panel, task editing, sync dialog
matrix.html    matrix page          matrix.js    drag and drop between quadrants
tabs.css       page look shared by calendar and matrix (cream panels on faint cat paw prints)
paws.svg       the repeated paw-print tile used as the Calendar and Matrix background
colors.css     urgency stripes and matrix-box tints, shared by all three pages
shared.js      urgency(), colorize(), toggleDone(): one place for a task's colours and tick animation

fonts/         Inter and IBM Plex Sans Thai, bundled so the app works offline
icon.png       app and tray icon (generated)
test/          node:test suite for store.js
tools/         make-icon.js
package.json   scripts and the electron-builder config ("build" field)
```

Things to keep in mind when changing code:

- Date helpers and "add todo" logic are duplicated across `renderer.js`, `calendar.js` and `matrix.js`. Change all copies.
- The widget height is defined twice and must match: `WIN_H` in `main.js` and `NORMAL_HEIGHT` in `renderer.js`.
- Tunable constants live at the top of their files: reminder times (`main.js`), `AUTO_DELETE_DAYS` (`renderer.js`),
  `KEEP_BACKUPS` (`store.js`), sync interval and limits (`gcal.js`).
- Electron ships its own `Temporal`, which can fail to find time-zone data. `gcal.js` removes it so `node-ical` falls back to
  its polyfill. Re-check this after upgrading Electron.
- Updating Electron regularly matters: it bundles Chromium. Run `npm outdated` and `npm audit`.

## Building the installer

`npm run dist` uses electron-builder (NSIS, per-user, no admin rights needed) and writes `dist/catdoit Setup <version>.exe`
(about 100 MB because Electron is bundled). It creates a Start-menu and a Desktop shortcut. Uninstalling does not delete user
data. `dist/` is git-ignored; publish installers through GitHub Releases rather than committing them.

An installed app is a snapshot of the code at build time: after changing code, run `npm run dist` and install the new
version over the old one. Your data is kept.

## Limitations

- Windows only (not tested on macOS or Linux).
- One Google calendar link; read-only.
- Full task editing (text, date, time) exists only in the Calendar page.
- A task's time is a label; reminders are not sent at that time.
- The data file has no schema version yet. Tests cover `store.js` only, not the UI.
