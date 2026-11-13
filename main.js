const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, screen, Notification } = require('electron');
const path = require('path');
const gcal = require('./gcal');
const { create: createStore } = require('./store');

const SHORTCUT = 'CommandOrControl+Shift+T';
const WIN_W = 320;
const WIN_H = 464; // 440 for the box + 24 of room above it for the cat

// Reminder times (local time). Edit these to taste.
const MORNING_HOUR = 8;
const MORNING_MINUTE = 30; // "what is due today" summary, sent once per day after this time
const EVENING_HOUR = 18; // "what is due tomorrow" heads-up, sent once per day after this hour

let win = null;
let calWin = null;
let tray = null;

// Windows needs an app id, otherwise notifications may not show up properly
app.setAppUserModelId('catdoit');

// The data folder keeps its original name on purpose. Electron derives the folder from the app name, and the Google
// calendar link is encrypted with a key stored inside that folder, so a new folder would lose the link and the history.
app.setPath('userData', path.join(app.getPath('appData'), 'todo-widget'));

// ---------- storage (one JSON file in the user's app-data folder) ----------
// Saving is crash-safe and a daily backup (newest 7 kept) sits in the "backups" folder next to it: see store.js.
let store = null;
function getStore() {
  if (!store) {
    store = createStore(app.getPath('userData'), (kind, day) => {
      const show = () =>
        kind === 'restored'
          ? notify('Todo data restored', 'The data file was damaged. The backup from ' + day + ' was restored.')
          : notify('Todo data could not be read', 'The data file was damaged and no backup was found. The damaged file was kept.');
      app.whenReady().then(() => setTimeout(show, 3000));
    });
  }
  return store;
}

const readData = () => getStore().read();
const writeData = data => getStore().write(data);

// ---------- settings (theme, cat, always on top) ----------
const THEMES = [
  ['cream', 'Cream'],
  ['sky', 'Sky blue'],
  ['mint', 'Mint'],
  ['lavender', 'Lavender'],
  ['peach', 'Peach'],
  ['pink', 'Pink'],
  ['white', 'White']
];

function getSettings() {
  const s = readData().settings || {};
  return { theme: s.theme || 'cream', cat: s.cat !== false, alwaysOnTop: !!s.alwaysOnTop };
}

function updateSettings(patch) {
  const data = readData();
  data.settings = { ...(data.settings || {}), ...patch };
  writeData(data);
  const s = getSettings();
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('settings:changed', s);
  return s;
}

// ---------- widget window ----------
function startPosition(saved) {
  const area = screen.getPrimaryDisplay().workArea;
  const fallback = { x: area.x + area.width - WIN_W - 24, y: area.y + 24 };
  if (!saved) return fallback;
  // make sure the saved spot is still on a connected screen
  const visible = screen.getAllDisplays().some(d => {
    const b = d.workArea;
    return saved.x >= b.x && saved.y >= b.y && saved.x < b.x + b.width - 60 && saved.y < b.y + b.height - 60;
  });
  return visible ? saved : fallback;
}

function createWindow() {
  const saved = readData();
  const pos = startPosition(saved.bounds);
  const onTop = getSettings().alwaysOnTop;

  win = new BrowserWindow({
    x: pos.x,
    y: pos.y,
    width: WIN_W,
    height: WIN_H,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: onTop, // off by default: the box lives on the desktop and other windows can cover it
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile('index.html');
  win.once('ready-to-show', () => win.show());

  win.on('moved', () => {
    const [x, y] = win.getPosition();
    const data = readData();
    data.bounds = { x, y };
    writeData(data);
  });

  // closing only hides the box; quit from the tray menu
  win.on('close', e => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWidget() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.moveTop(); // it may be sitting behind the calendar window
  win.focus();
  win.webContents.send('focus-input');
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible() && win.isFocused()) {
    win.hide();
  } else {
    // hidden, or visible but buried under other windows: bring it to the front
    showWidget();
  }
}

// ---------- calendar window ----------
function openCalendar(page) {
  const file = typeof page === 'string' ? page : 'calendar.html';
  if (calWin) {
    if (!calWin.webContents.getURL().endsWith(file)) calWin.loadFile(file);
    if (calWin.isMinimized()) calWin.restore();
    calWin.show();
    calWin.focus();
    return;
  }
  calWin = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 780,
    minHeight: 560,
    title: 'catdoit',
    backgroundColor: '#f8f1e6', // shown for a moment before the page paints; matches the page's cream
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  calWin.loadFile(file);
  calWin.on('closed', () => {
    calWin = null;
  });
}

// ---------- reminders (desktop notifications) ----------
const pad = n => String(n).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', showWidget);
  n.show();
}

function summarize(list) {
  const lines = list.slice(0, 4).map(t => '• ' + t.text);
  if (list.length > 4) lines.push('…and ' + (list.length - 4) + ' more');
  return lines.join('\n');
}

function checkReminders() {
  const data = readData();
  const open = (data.todos || []).filter(t => !t.done && t.deadline);
  const now = new Date();
  const today = dayKey(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = dayKey(tomorrowDate);

  const sent = data.reminders || {};
  let changed = false;

  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes >= MORNING_HOUR * 60 + MORNING_MINUTE && sent.morningDay !== today) {
    sent.morningDay = today;
    changed = true;
    // due today plus anything overdue, earliest first
    const due = open.filter(t => t.deadline <= today).sort((a, b) => a.deadline.localeCompare(b.deadline));
    if (due.length) notify(due.length + ' to do today', summarize(due));
  }

  if (now.getHours() >= EVENING_HOUR && sent.eveningDay !== today) {
    sent.eveningDay = today;
    changed = true;
    const soon = open.filter(t => t.deadline === tomorrow);
    if (soon.length) notify(soon.length + ' due tomorrow', summarize(soon));
  }

  if (changed) {
    data.reminders = sent;
    writeData(data);
  }
}

// ---------- tray ----------
function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('catdoit');
  tray.on('click', toggleWindow);

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show / Hide  (' + SHORTCUT.replace('CommandOrControl', 'Ctrl') + ')', click: toggleWindow },
      { label: 'Open calendar', click: () => openCalendar('calendar.html') },
      { label: 'Open matrix', click: () => openCalendar('matrix.html') },
      { type: 'separator' },
      {
        label: 'Theme',
        submenu: THEMES.map(([id, label]) => ({
          label,
          type: 'radio',
          checked: getSettings().theme === id,
          click: () => updateSettings({ theme: id })
        }))
      },
      {
        label: 'Show cat',
        type: 'checkbox',
        checked: getSettings().cat,
        click: item => updateSettings({ cat: item.checked })
      },
      {
        label: 'Always on top',
        type: 'checkbox',
        checked: getSettings().alwaysOnTop,
        click: item => {
          win.setAlwaysOnTop(item.checked);
          updateSettings({ alwaysOnTop: item.checked });
        }
      },
      {
        label: 'Start with computer',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: item => app.setLoginItemSettings({ openAtLogin: item.checked })
      },
      { label: 'Send test reminder', click: () => notify('Test reminder', '• If you can see this, reminders work') },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          app.isQuitting = true;
          app.quit();
        }
      }
    ])
  );
}

// ---------- app lifecycle ----------
// Only one copy runs at a time. Starting a second copy normally just brings the first to the front,
// which means a copy started BEFORE you edited the code keeps running the OLD code.
// Start with `npm run restart` (adds --replace) to make the running copy quit and take over.
function boot() {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--replace')) {
      app.isQuitting = true;
      app.quit();
    } else {
      toggleWindow();
    }
  });

  app.whenReady().then(() => {
    if (app.dock) app.dock.hide(); // macOS: no dock icon, it is a widget
    createWindow();
    createTray();
    globalShortcut.register(SHORTCUT, toggleWindow);

    ipcMain.handle('settings:get', () => getSettings());
    ipcMain.handle('todos:load', () => readData().todos || []);
    ipcMain.handle('todos:save', (event, todos) => {
      if (!Array.isArray(todos)) return;
      const data = readData();
      // tasks that were not done before and are now: this is the one place that sees every window's changes
      const before = new Map((data.todos || []).map(t => [t.id, t]));
      const finished = todos.some(t => t.done && !(before.get(t.id) || {}).done);
      data.todos = todos;
      delete data.stats; // left over from a removed streak feature
      writeData(data);
      // keep the widget and the calendar in step with each other
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.webContents !== event.sender) w.webContents.send('todos:changed', todos);
      }
      if (finished && win) win.webContents.send('cheer'); // the cat celebrates, whichever window ticked the task
    });
    gcal.register({ ipcMain, BrowserWindow, readData, writeData, notify });
    ipcMain.on('win:hide', () => win && win.hide());
    ipcMain.on('win:widget', showWidget);
    ipcMain.on('win:calendar', () => openCalendar('calendar.html'));
    ipcMain.on('win:matrix', () => openCalendar('matrix.html'));
    // the page tells us how tall it needs to be (compact mode shrinks to fit the list)
    ipcMain.on('win:resize', (_e, h) => {
      if (!win) return;
      const height = Math.max(90, Math.min(WIN_H, Math.round(Number(h) || WIN_H)));
      win.setSize(WIN_W, height);
      // some platforms ignore setSize on a fixed-size window: unlock it just for this change
      if (win.getSize()[1] !== height) {
        win.setResizable(true);
        win.setSize(WIN_W, height);
        win.setResizable(false);
      }
    });

    setTimeout(checkReminders, 5000);
    setInterval(checkReminders, 60 * 1000);
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', e => e.preventDefault()); // keep running in the tray
}

if (app.requestSingleInstanceLock()) {
  boot();
} else if (process.argv.includes('--replace')) {
  // the old copy has been told to quit: wait until it lets go, then take over
  let tries = 0;
  const wait = setInterval(() => {
    if (app.requestSingleInstanceLock()) {
      clearInterval(wait);
      boot();
    } else if (++tries > 20) {
      clearInterval(wait);
      app.quit();
    }
  }, 500);
} else {
  app.quit();
}
