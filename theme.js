// Applies the saved theme and the "show cat" switch. Loaded by both the widget and the calendar.
function applySettings(s) {
  s = s || {};
  window.currentSettings = s; // scripts that load later (cat.js) read this
  document.documentElement.dataset.theme = s.theme || 'cream';
  window.dispatchEvent(new CustomEvent('settings', { detail: s }));
}

window.api.getSettings().then(applySettings);
window.api.onSettingsChanged(applySettings);
