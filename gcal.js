// Read-only Google Calendar sync through iCal (.ics) links, plus the per-day notes.
//
//  * "Secret address in iCal format" of your own calendar -> your events
//  * a public holiday calendar (Thai holidays by default)   -> holidays
//
// The app only downloads and reads. Nothing is ever written back to Google.
// The secret link is stored encrypted with Windows' own key store (Electron safeStorage)
// in the app-data folder, never in the project folder, and it is never sent to the pages
// or written to a log.
const crypto = require('crypto');
const { net, safeStorage, powerMonitor } = require('electron');
// Electron's built-in Temporal can fail to find its time-zone data on some machines, which breaks events that
// carry a time zone. Dropping it makes the calendar reader use its bundled polyfill, which relies on Intl instead.
try {
  delete globalThis.Temporal;
} catch {}
const ical = require('node-ical');

// Keeping the app light for years: a Google calendar file holds EVERY event since the calendar was made, so it only
// grows. Reading it is the one heavy job, so it runs rarely, never while the computer is idle, and is skipped
// altogether when the file has not changed (Google sends no ETag, so we compare a fingerprint of the content).
const REFRESH_MS = 2 * 60 * 60 * 1000; // normal refresh interval
const RETRY_MS = 30 * 60 * 1000; // after a failed refresh, try again sooner
const CHECK_MS = 10 * 60 * 1000; // how often we look at whether a refresh is due
const IDLE_SECONDS = 15 * 60; // no keyboard or mouse for this long = nobody is looking, skip the refresh
const STALE_MS = 10 * 60 * 1000; // on start-up, skip the download if the cache is newer than this
const REPARSE_MS = 20 * 60 * 60 * 1000; // even if unchanged, re-read at least daily so the 90/400-day window moves on
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_INSTANCES = 800; // per recurring event, so a daily event from 2010 cannot flood the list
const DAYS_BACK = 90;
const DAYS_AHEAD = 400;

// Google's public Thai holiday calendar (the "วันหยุดในไทย" one). Editable in the settings panel.
const DEFAULT_HOLIDAY_URL =
  'https://calendar.google.com/calendar/ical/th.th%23holiday%40group.v.calendar.google.com/public/basic.ics';

const pad = n => String(n).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const timeKey = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

// ---------- the link: validate, store encrypted ----------
function cleanUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return '';
  if (u.toLowerCase().startsWith('webcal://')) u = 'https://' + u.slice(9);
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    throw new Error('That does not look like a link.');
  }
  if (parsed.protocol !== 'https:') throw new Error('The link must start with https://');
  return parsed.toString();
}

function seal(text) {
  if (safeStorage.isEncryptionAvailable()) return { enc: true, v: safeStorage.encryptString(text).toString('base64') };
  return { enc: false, v: text };
}

function unseal(box) {
  if (!box || !box.v) return '';
  try {
    return box.enc ? safeStorage.decryptString(Buffer.from(box.v, 'base64')) : box.v;
  } catch {
    return ''; // e.g. the Windows account changed: the user simply pastes the link again
  }
}

// ---------- download + parse ----------
async function download(url) {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(25000), redirect: 'follow' });
  if (!res.ok) throw new Error('Google answered with error ' + res.status + '. Check the link.');
  const text = await res.text();
  if (text.length > MAX_BYTES) {
    throw new Error('The calendar file is bigger than ' + MAX_BYTES / 1024 / 1024 + ' MB, so it was not read. Tell the developer.');
  }
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That link did not return a calendar file.');
  return text;
}

function eventShape(ev, start, end, source, id) {
  const allDay = ev.datetype === 'date';
  let first = dayKey(start);
  let last;
  if (allDay) {
    // an all-day event ends the day AFTER its last day in iCal, so step back one day
    last = dayKey(addDays(end || addDays(start, 1), -1));
    if (last < first) last = first;
  } else {
    last = dayKey(end || start);
    if (last < first) last = first;
  }
  return {
    id,
    title: String(ev.summary && ev.summary.val !== undefined ? ev.summary.val : ev.summary || '(no title)'),
    start: first,
    end: last,
    time: allDay ? null : timeKey(start),
    source
  };
}

function expand(text, source, from, to) {
  const data = ical.sync.parseICS(text);
  const out = [];
  for (const key of Object.keys(data)) {
    const ev = data[key];
    if (!ev || ev.type !== 'VEVENT' || !ev.start) continue;
    if (String(ev.status || '').toUpperCase() === 'CANCELLED') continue;

    if (ev.rrule && typeof ev.rrule.between === 'function') {
      const length = ev.end ? ev.end - ev.start : 0;
      const skip = new Set();
      for (const k of Object.keys(ev.exdate || {})) skip.add(k.slice(0, 10));
      let n = 0;
      for (const at of ev.rrule.between(from, to, true)) {
        if (++n > MAX_INSTANCES) break;
        const k = dayKey(at);
        if (skip.has(k) || skip.has(at.toISOString().slice(0, 10))) continue;
        const moved = ev.recurrences && (ev.recurrences[k] || ev.recurrences[at.toISOString().slice(0, 10)]);
        if (moved && moved.start) {
          out.push(eventShape(moved, moved.start, moved.end, source, key + '@' + k));
        } else {
          out.push(eventShape(ev, at, length ? new Date(at.getTime() + length) : null, source, key + '@' + k));
        }
      }
      // single instances that were moved out of the window's rule still count if inside the window
      for (const [k, moved] of Object.entries(ev.recurrences || {})) {
        if (!moved || !moved.start || moved.start < from || moved.start > to) continue;
        const id = key + '@' + k;
        if (!out.some(o => o.id === id)) out.push(eventShape(moved, moved.start, moved.end, source, id));
      }
    } else {
      const end = ev.end || null;
      if ((end || ev.start) < from || ev.start > to) continue;
      out.push(eventShape(ev, ev.start, end, source, key));
    }
  }
  return out;
}

// prev = { hash, parsedAt } from the last successful read of this source.
// Returns { unchanged: true } when the file is the same as last time (nothing is parsed), else the events and a new fingerprint.
async function fetchEvents(url, source, prev) {
  const text = await download(url);
  // Google stamps every event with the moment the file was made (DTSTAMP), which changes each second even when
  // nothing in the calendar did, so those lines are left out of the fingerprint.
  const hash = crypto.createHash('sha256').update(text.replace(/^DTSTAMP[^\r\n]*\r?\n/gm, '')).digest('hex');
  if (prev && prev.hash === hash && Date.now() - prev.parsedAt < REPARSE_MS) return { unchanged: true };
  const now = new Date();
  const from = addDays(now, -DAYS_BACK);
  const to = addDays(now, DAYS_AHEAD);
  return { events: expand(text, source, from, to), cache: { hash, parsedAt: Date.now() } };
}

// ---------- wiring into the app ----------
const SOURCE_NAME = { google: 'Google Calendar', holiday: 'Holiday calendar' };

function register({ ipcMain, BrowserWindow, readData, writeData, notify }) {
  let syncing = null;

  const cal = () => {
    const d = readData();
    d.calendar = d.calendar || {};
    return d;
  };

  const config = () => {
    const c = cal().calendar;
    return {
      hasUrl: !!(c.url && c.url.v),
      holidays: { enabled: c.holidaysEnabled !== false, url: c.holidaysUrl || DEFAULT_HOLIDAY_URL },
      fetchedAt: c.fetchedAt || null,
      status: c.status || {},
      syncing: !!syncing
    };
  };

  const broadcast = (channel, payload) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, payload);
  };

  async function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      broadcast('cal:status', { ...config(), syncing: true });
      const data = cal();
      const c = data.calendar;
      const status = {};
      const cache = {};
      let events = [];

      const jobs = [];
      const mine = unseal(c.url);
      if (mine) jobs.push(['google', mine]);
      if (c.holidaysEnabled !== false) jobs.push(['holiday', c.holidaysUrl || DEFAULT_HOLIDAY_URL]);

      for (const [source, url] of jobs) {
        const keep = () => (c.events || []).filter(x => x.source === source);
        try {
          const r = await fetchEvents(url, source, c.cache && c.cache[source]);
          if (r.unchanged) {
            events = events.concat(keep()); // same file as last time: nothing to read
            cache[source] = c.cache[source];
          } else {
            events = events.concat(r.events);
            cache[source] = r.cache;
          }
          status[source] = 'ok';
        } catch (e) {
          // never print the link itself: keep only a short, safe message
          status[source] = e && e.name === 'TimeoutError' ? 'The download took too long.' : String((e && e.message) || e).slice(0, 160);
          // keep what we already had for this source, so one bad refresh does not blank the calendar
          events = events.concat(keep());
          if (c.cache && c.cache[source]) cache[source] = c.cache[source];
          // tell the user once per new problem, not every retry
          if (notify && (c.status || {})[source] !== status[source]) {
            notify((SOURCE_NAME[source] || 'Calendar') + ' could not be updated', status[source]);
          }
        }
      }

      const fresh = cal();
      fresh.calendar = { ...fresh.calendar, events, status, cache, fetchedAt: Date.now() };
      writeData(fresh);
      syncing = null;
      broadcast('events:changed', events);
      broadcast('cal:status', config());
      return config();
    })();
    return syncing;
  }

  ipcMain.handle('events:get', () => cal().calendar.events || []);
  ipcMain.handle('cal:config', () => config());
  ipcMain.handle('cal:sync', () => sync());

  // patch: { url?: string ('' removes it), holidaysEnabled?: boolean, holidaysUrl?: string }
  ipcMain.handle('cal:set', async (_e, patch) => {
    const data = cal();
    const c = data.calendar;
    if (patch && typeof patch.url === 'string') {
      const clean = cleanUrl(patch.url);
      c.url = clean ? seal(clean) : null;
      if (!clean) c.events = (c.events || []).filter(x => x.source !== 'google');
    }
    if (patch && typeof patch.holidaysEnabled === 'boolean') {
      c.holidaysEnabled = patch.holidaysEnabled;
      if (!patch.holidaysEnabled) c.events = (c.events || []).filter(x => x.source !== 'holiday');
    }
    if (patch && typeof patch.holidaysUrl === 'string') {
      const clean = cleanUrl(patch.holidaysUrl);
      c.holidaysUrl = clean || null;
    }
    writeData(data);
    // a refresh that started before this change does not know the new link: let it finish, then sync again
    if (syncing) await syncing.catch(() => {});
    return sync();
  });

  // ----- personal notes, one text per day -----
  ipcMain.handle('notes:get', () => cal().notes || {});
  ipcMain.handle('notes:set', (event, day, text) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return;
    const data = cal();
    data.notes = data.notes || {};
    const t = String(text || '').slice(0, 2000);
    if (t.trim()) data.notes[day] = t;
    else delete data.notes[day];
    writeData(data);
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.webContents !== event.sender) w.webContents.send('notes:changed', data.notes);
    }
  });

  // first sync shortly after start (skipped when the cache is fresh), then only when one is due
  const c0 = cal().calendar;
  if (!c0.fetchedAt || Date.now() - c0.fetchedAt > STALE_MS) setTimeout(sync, 4000);

  const due = () => {
    const c = cal().calendar;
    if (!c.fetchedAt) return true;
    const failed = Object.values(c.status || {}).some(s => s !== 'ok');
    return Date.now() - c.fetchedAt >= (failed ? RETRY_MS : REFRESH_MS);
  };
  const idle = () => {
    try {
      return powerMonitor.getSystemIdleTime() >= IDLE_SECONDS;
    } catch {
      return false;
    }
  };
  // nobody at the computer = nothing to update for; the check after they come back catches up
  setInterval(() => {
    if (due() && !idle()) sync();
  }, CHECK_MS);
  const catchUp = () => setTimeout(() => due() && sync(), 5000);
  powerMonitor.on('resume', catchUp);
  powerMonitor.on('unlock-screen', catchUp);
}

module.exports = { register, expand, cleanUrl, DEFAULT_HOLIDAY_URL };
