const listEl = document.getElementById('list');
const inputEl = document.getElementById('input');
const countEl = document.getElementById('count');
const clearEl = document.getElementById('clear');
const dateEl = document.getElementById('date');
const dateBtn = document.getElementById('dateBtn');
const dateText = document.getElementById('dateText');
const chipsEl = document.getElementById('chips');

// Completed tasks are deleted automatically this many days after
// they were finished (or after their deadline, if they have one).
const AUTO_DELETE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

const NORMAL_HEIGHT = 464; // keep in step with WIN_H in main.js (440 box + 24 for the cat)
const toggleBtn = document.getElementById('toggle');
const chev = document.getElementById('chev');

let todos = [];
let compact = false; // compact = only the tasks to do, no input box
let pendingDeadline = ''; // deadline chosen for the task being typed, 'YYYY-MM-DD' or ''
let enterId = null; // the task that was just added: it slides in

const save = () => window.api.save(todos);

// ---------- dates ----------
const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const parseDay = s => new Date(s + 'T00:00:00'); // local midnight
const today = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
const fmt = s => parseDay(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function dueInfo(t) {
  if (!t.deadline) return null;
  const diff = Math.round((parseDay(t.deadline) - today()) / DAY);
  let text = fmt(t.deadline);
  let cls = '';
  if (!t.done) {
    if (diff < 0) { text += ' · overdue'; cls = 'late'; }
    else if (diff === 0) { text = 'Today'; cls = 'soon'; }
    else if (diff === 1) { text = 'Tomorrow'; cls = 'soon'; }
  }
  if (t.time) text += ' · ' + t.time; // set from the calendar's edit form
  return { text, cls };
}

// ---------- auto clean ----------
function purgeOld() {
  const now = Date.now();
  const before = todos.length;
  todos = todos.filter(t => {
    if (!t.done) return true; // unfinished tasks are never deleted automatically
    if (!t.doneAt) t.doneAt = now; // finished in an older version: start the clock now
    const base = t.deadline ? parseDay(t.deadline).getTime() : t.doneAt;
    return now - base < AUTO_DELETE_DAYS * DAY;
  });
  return todos.length !== before;
}

// ---------- render ----------
function render() {
  // unfinished first (earliest deadline on top, no deadline last), finished sink to the bottom
  const sorted = (compact ? todos.filter(t => !t.done) : [...todos]).sort((a, b) => {
    if (a.done !== b.done) return a.done - b.done;
    if (a.done) return 0;
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
    if (a.deadline) return -1;
    if (b.deadline) return 1;
    return 0;
  });
  listEl.innerHTML = '';

  if (sorted.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Nothing to do';
    listEl.appendChild(empty);
  }

  for (const t of sorted) {
    const li = document.createElement('li');
    if (t.done) li.classList.add('done');
    window.catdoit.colorize(li, t); // deadline stripe + matrix-box tint
    if (t.id === enterId) li.classList.add('enter');

    const check = document.createElement('button');
    check.className = 'check';
    check.title = t.done ? 'Mark as not done' : 'Mark as done';
    check.onclick = () => window.catdoit.toggleDone(t, li, check, save, render);

    const body = document.createElement('div');
    body.className = 'body';

    const label = document.createElement('div');
    label.className = 'label';
    label.textContent = t.text;
    label.title = 'Double-click to edit';
    label.ondblclick = () => startEdit(t, label);
    body.appendChild(label);

    const due = dueInfo(t);
    if (due) {
      const d = document.createElement('div');
      d.className = 'due ' + due.cls;
      d.textContent = due.text;
      body.appendChild(d);
    }

    const del = document.createElement('button');
    del.className = 'del';
    del.title = 'Delete';
    del.innerHTML = '&times;';
    del.onclick = () => {
      todos = todos.filter(x => x.id !== t.id);
      save();
      render();
    };

    li.append(check, body, del);
    listEl.appendChild(li);
  }

  enterId = null;
  const left = todos.filter(t => !t.done).length;
  countEl.textContent = left ? left + ' left' : '';
  clearEl.classList.toggle('show', todos.some(t => t.done));
  fitWindow();
}

// ---------- compact / normal size ----------
function fitWindow() {
  if (!compact) return window.api.resize(NORMAL_HEIGHT);
  // the card wraps its content in compact mode; add the page margins (34px top for the cat, 10px bottom)
  const card = document.querySelector('.card');
  window.api.resize(card.offsetHeight + 44);
}

function setCompact(on, persist = true) {
  compact = on;
  document.body.classList.toggle('compact', on);
  toggleBtn.title = on ? 'Expand' : 'Minimize';
  chev.setAttribute('d', on ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'); // chevron down / up
  if (persist) {
    try { localStorage.setItem('compact', on ? '1' : '0'); } catch {}
  }
  render();
  if (!on) inputEl.focus();
}

function startEdit(todo, labelEl) {
  const edit = document.createElement('input');
  edit.className = 'edit';
  edit.value = todo.text;
  edit.maxLength = 200;
  labelEl.replaceWith(edit);
  edit.focus();
  edit.select();

  let finished = false;
  const finish = commit => {
    if (finished) return;
    finished = true;
    const v = edit.value.trim();
    if (commit && v) todo.text = v;
    save();
    render();
  };
  edit.onblur = () => finish(true);
  edit.onkeydown = e => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
}

// ---------- adding ----------
function setPendingDeadline(v) {
  pendingDeadline = v || '';
  dateEl.value = pendingDeadline;
  dateText.textContent = pendingDeadline ? fmt(pendingDeadline) : '';
  dateBtn.classList.toggle('set', !!pendingDeadline);
  dateBtn.title = pendingDeadline ? 'Click to change, double-click to remove' : 'Set a deadline (optional)';
  syncChips();
}

// quick deadline buttons: they appear once something is typed (or a date is chosen) and highlight the active one
function syncChips() {
  chipsEl.hidden = compact || (!inputEl.value.trim() && !pendingDeadline);
  for (const b of chipsEl.querySelectorAll('button')) {
    const d = new Date();
    d.setDate(d.getDate() + Number(b.dataset.d));
    b.classList.toggle('on', dayKey(d) === pendingDeadline);
  }
}

function addTodo(text) {
  const v = text.trim();
  if (!v) return;
  enterId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  todos.push({
    id: enterId,
    text: v,
    done: false,
    doneAt: null,
    deadline: pendingDeadline || null
  });
  setPendingDeadline('');
  save();
  render();
  listEl.scrollTop = 0;
  if (window.catHop) window.catHop(); // the cat hops to welcome it
}

inputEl.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    addTodo(inputEl.value);
    inputEl.value = '';
    syncChips();
  }
});
inputEl.addEventListener('input', syncChips);
chipsEl.onclick = e => {
  const b = e.target.closest('button[data-d]');
  if (!b) return;
  const d = new Date();
  d.setDate(d.getDate() + Number(b.dataset.d));
  setPendingDeadline(pendingDeadline === dayKey(d) ? '' : dayKey(d)); // click again to remove
  inputEl.focus();
};

dateBtn.onclick = () => dateEl.showPicker();
dateBtn.ondblclick = () => setPendingDeadline('');
dateEl.onchange = () => {
  setPendingDeadline(dateEl.value);
  inputEl.focus();
};

clearEl.onclick = () => {
  todos = todos.filter(t => !t.done);
  save();
  render();
};

toggleBtn.onclick = () => setCompact(!compact);
document.getElementById('calendar').onclick = () => window.api.openCalendar();
document.getElementById('matrix').onclick = () => window.api.openMatrix();
// the calendar window changed something
window.api.onTodosChanged(list => {
  todos = list || [];
  render();
});
document.getElementById('hide').onclick = () => window.api.hide();

// the cat's reaction when a task is finished (from any window)
window.api.onCheer(() => window.catCheer && window.catCheer());

window.api.onFocusInput(() => {
  // the app can stay open for weeks, so clean up and refresh labels every time it is shown
  if (purgeOld()) save();
  let wasCompact = false;
  try { wasCompact = localStorage.getItem('compact') === '1'; } catch {}
  setCompact(wasCompact, false);
  inputEl.focus();
});

// web fonts change text height, so re-measure once they are ready
document.fonts.ready.then(() => fitWindow());

window.api.load().then(data => {
  todos = data || [];
  if (purgeOld()) save();
  let wasCompact = false;
  try { wasCompact = localStorage.getItem('compact') === '1'; } catch {}
  setCompact(wasCompact, false);
  inputEl.focus();
});
