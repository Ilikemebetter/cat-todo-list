const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('todos:load'),
  save: todos => ipcRenderer.invoke('todos:save', todos),
  hide: () => ipcRenderer.send('win:hide'),
  resize: h => ipcRenderer.send('win:resize', h),
  openCalendar: () => ipcRenderer.send('win:calendar'),
  openMatrix: () => ipcRenderer.send('win:matrix'),
  openWidget: () => ipcRenderer.send('win:widget'),
  // the cat's cheer when a task is finished in any window
  onCheer: cb => ipcRenderer.on('cheer', () => cb()),
  onFocusInput: cb => ipcRenderer.on('focus-input', cb),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  onSettingsChanged: cb => ipcRenderer.on('settings:changed', (_e, s) => cb(s)),
  // Google Calendar (read-only), holidays and notes
  getEvents: () => ipcRenderer.invoke('events:get'),
  onEventsChanged: cb => ipcRenderer.on('events:changed', (_e, ev) => cb(ev)),
  getCalConfig: () => ipcRenderer.invoke('cal:config'),
  setCalConfig: patch => ipcRenderer.invoke('cal:set', patch),
  syncNow: () => ipcRenderer.invoke('cal:sync'),
  onCalStatus: cb => ipcRenderer.on('cal:status', (_e, s) => cb(s)),
  getNotes: () => ipcRenderer.invoke('notes:get'),
  setNote: (day, text) => ipcRenderer.invoke('notes:set', day, text),
  onNotesChanged: cb => ipcRenderer.on('notes:changed', (_e, n) => cb(n)),
  // another window (widget or calendar) changed the list
  onTodosChanged: cb => ipcRenderer.on('todos:changed', (_e, todos) => cb(todos))
});
