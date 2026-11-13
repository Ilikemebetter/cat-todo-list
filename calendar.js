const MAX_CHIPS = 3; // items (holidays, events, tasks) shown inside one day cell before "+N more"
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const $ = id => document.getElementById(id);

let todos = [];
let events = []; // read from Google Calendar and the holiday calendar (read only)
let byDay = new Map(); // 'YYYY-MM-DD' -> events on that day
let notes = {}; // 'YYYY-MM-DD' -> text
let viewMonth = firstOfMonth(new Date()); // the month on screen
let selected = dayKey(new Date()); // the day shown in the side panel, 'YYYY-MM-DD'
let dragId = null; // the task being dragged onto a day
let landedId = null; // the task that was just dropped: it pops into place

// ---------- dates ----------
function pad(n) { return String(n).padStart(2, '0'); }
function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseDay(s) { return new Date(s + 'T00:00:00'); }
function firstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function todayKey() { return dayKey(new Date()); }
function pretty(s, opts) { return parseDay(s).toLocaleDateString('en-GB', opts); }

// ---------- data ----------
const save = () => window.api.save(todos);

function tasksOn(key) {
  // unfinished first, finished last
  return todos.filter(t => t.deadline === key).sort((a, b) => a.done - b.done || (a.time || '').localeCompare(b.time || ''));
}

function indexEvents() {
  byDay = new Map();
  for (const e of events) {
    let d = parseDay(e.start);
    const last = e.end || e.start;
    for (let i = 0; i < 60; i++) {
      const k = dayKey(d);
      if (k > last) break;
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(e);
      d.setDate(d.getDate() + 1);
    }
  }
  // holidays first, then timed events by time, all-day events before timed ones
  for (const list of byDay.values()) {
    list.sort((a, b) => (a.source === 'holiday' ? 0 : 1) - (b.source === 'holiday' ? 0 : 1) || (a.time || '').localeCompare(b.time || ''));
  }
}
const eventsOn = key => byDay.get(key) || [];

// ---------- month grid ----------
function renderGrid() {
  $('monthTitle').textContent = viewMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const grid = $('grid');
  grid.innerHTML = '';
  const start = new Date(viewMonth);
  start.setDate(1 - viewMonth.getDay()); // go back to the Sunday on or before the 1st
  const today = todayKey();

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = dayKey(d);

    const cell = document.createElement('div');
    cell.className = 'cell';
    if (d.getMonth() !== viewMonth.getMonth()) cell.classList.add('other');
    if (key === today) cell.classList.add('today');
    if (key === selected) cell.classList.add('selected');

    const num = document.createElement('div');
    num.className = 'num';
    num.textContent = d.getDate();
    cell.appendChild(num);

    const list = tasksOn(key);
    const evs = eventsOn(key);
    if (list.length) {
      cell.classList.add('has');
      if (list.every(t => t.done)) cell.classList.add('alldone');
      else if (key < today) cell.classList.add('late');
    }
    if (evs.some(e => e.source === 'holiday')) cell.classList.add('hol');
    if (evs.some(e => e.source !== 'holiday')) cell.classList.add('hasev');
    if (notes[key]) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.title = 'Has a note';
      cell.appendChild(dot);
    }

    // what to draw in the cell, in this order: holidays, events, tasks
    const chips = [];
    for (const e of evs) {
      const chip = document.createElement('div');
      chip.className = 'chip ' + (e.source === 'holiday' ? 'hol' : 'ev');
      if (e.time) {
        const t = document.createElement('b');
        t.textContent = e.time;
        chip.appendChild(t);
      }
      chip.appendChild(document.createTextNode(e.title));
      chip.title = (e.time ? e.time + ' ' : '') + e.title;
      chips.push(chip);
    }
    for (const t of list) {
      const chip = document.createElement('div');
      chip.className = 'chip' + (t.done ? ' done' : key < today ? ' late' : '');
      window.catdoit.colorize(chip, t); // deadline stripe + matrix-box tint
      if (t.id === landedId) chip.classList.add('enter');
      chip.draggable = true; // drag it onto another day to move its deadline
      chip.ondragstart = e => startDrag(e, t.id);
      chip.ondragend = endDrag;
      if (t.time) {
        const b = document.createElement('b');
        b.textContent = t.time;
        chip.appendChild(b);
      }
      chip.appendChild(document.createTextNode(t.text));
      chip.title = (t.time ? t.time + ' ' : '') + t.text;
      chips.push(chip);
    }
    chips.slice(0, MAX_CHIPS).forEach(c => cell.appendChild(c));
    if (chips.length > MAX_CHIPS) {
      const more = document.createElement('div');
      more.className = 'more';
      more.textContent = '+' + (chips.length - MAX_CHIPS) + ' more';
      cell.appendChild(more);
    }

    // drop a dragged task here to move its deadline to this day
    cell.ondragover = e => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      cell.classList.add('drop');
    };
    cell.ondragleave = e => {
      if (!cell.contains(e.relatedTarget)) cell.classList.remove('drop');
    };
    cell.ondrop = e => {
      if (!dragId) return;
      e.preventDefault();
      moveTask(dragId, key);
    };

    cell.onclick = () => {
      selected = key;
      if (d.getMonth() !== viewMonth.getMonth()) viewMonth = firstOfMonth(d);
      render();
    };
    grid.appendChild(cell);
  }
}

// ---------- side panel ----------
function taskRow(t, opts = {}) {
  const li = document.createElement('li');
  if (t.done) li.classList.add('done');
  window.catdoit.colorize(li, t); // deadline stripe + matrix-box tint
  if (t.id === landedId) li.classList.add('enter');
  li.draggable = true; // drag it onto a day in the calendar to move its deadline
  li.ondragstart = e => startDrag(e, t.id);
  li.ondragend = endDrag;

  const check = document.createElement('button');
  check.className = 'check';
  check.title = t.done ? 'Mark as not done' : 'Mark as done';
  check.onclick = () => window.catdoit.toggleDone(t, li, check, save, render);

  const txt = document.createElement('div');
  txt.className = 'txt';
  txt.textContent = t.text;
  txt.title = 'Double-click to edit, or drag onto a day to move it';
  txt.ondblclick = () => startEdit(t, li);
  const subText = [opts.sub, t.time].filter(Boolean).join(' · ');
  if (subText) {
    const sub = document.createElement('span');
    sub.className = 'sub' + (opts.subLate ? ' late' : '');
    sub.textContent = subText;
    txt.appendChild(sub);
  }

  li.append(check, txt);

  const ed = document.createElement('button');
  ed.className = 'del ed';
  ed.title = 'Edit the text, date and time';
  ed.textContent = '✎';
  ed.onclick = () => startEdit(t, li);

  if (opts.action) {
    const go = document.createElement('button');
    go.className = 'go';
    go.textContent = opts.action.label;
    go.title = opts.action.title;
    go.onclick = opts.action.run;
    li.appendChild(go);
  }
  li.appendChild(ed);

  const del = document.createElement('button');
  del.className = 'del';
  del.title = 'Delete';
  del.innerHTML = '&times;';
  del.onclick = () => {
    todos = todos.filter(x => x.id !== t.id);
    save();
    render();
  };
  li.appendChild(del);
  return li;
}

// ---------- drag a task onto a day ----------
function startDrag(e, id) {
  dragId = id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', id);
  e.currentTarget.classList.add('dragging');
}

function endDrag() {
  dragId = null;
  document.querySelectorAll('.drop, .dragging').forEach(el => el.classList.remove('drop', 'dragging'));
}

function moveTask(id, key) {
  const t = todos.find(x => x.id === id);
  if (t && t.deadline !== key) {
    t.deadline = key;
    save();
    selected = key;
    landedId = id; // it pops into place on the new day
  }
  endDrag();
  render();
}

// turns one row into a small form: text, date (empty = no deadline) and an optional time
function startEdit(t, li) {
  const field = (type, cls, value, title) => {
    const i = document.createElement('input');
    i.type = type;
    i.className = cls;
    i.value = value || '';
    i.title = title;
    return i;
  };
  const text = field('text', 'e-text', t.text, 'Task');
  text.maxLength = 200;
  const date = field('date', 'e-date', t.deadline, 'Deadline (leave empty for no deadline)');
  const time = field('time', 'e-time', t.time, 'Time (optional, needs a date)');

  const finish = commit => {
    if (commit) {
      const v = text.value.trim();
      if (v) t.text = v;
      t.deadline = date.value || null;
      t.time = date.value && time.value ? time.value : null;
      save();
    }
    render();
  };
  const button = (label, cls, commit) => {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = label;
    b.onclick = () => finish(commit);
    return b;
  };

  const row = document.createElement('div');
  row.className = 'e-row';
  row.append(date, time, button('Save', 'go solid', true), button('Cancel', 'go', false));

  li.className = 'editing';
  li.draggable = false; // so selecting text in the form does not start a drag
  li.innerHTML = '';
  li.append(text, row);
  li.onkeydown = e => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  text.focus();
  text.select();
}

function fillList(ul, items, emptyText) {
  ul.innerHTML = '';
  if (!items.length && emptyText) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = emptyText;
    ul.appendChild(e);
  }
  items.forEach(li => ul.appendChild(li));
}

function renderSide() {
  const today = todayKey();
  const left = tasksOn(selected).filter(t => !t.done).length;

  const title = $('selTitle');
  title.textContent = pretty(selected, { weekday: 'long', day: 'numeric', month: 'long' });
  if (selected === today) {
    const tag = document.createElement('small');
    tag.textContent = 'Today';
    title.appendChild(tag);
  }

  const info = $('dayInfo');
  info.innerHTML = '';
  for (const e of eventsOn(selected)) {
    const li = document.createElement('li');
    if (e.source === 'holiday') li.className = 'hol';
    li.textContent = e.title;
    const when = document.createElement('small');
    when.textContent = e.source === 'holiday' ? 'Public holiday' : e.time ? e.time : 'All day';
    li.appendChild(when);
    info.appendChild(li);
  }

  fillList($('selList'), tasksOn(selected).map(t => taskRow(t)), eventsOn(selected).length ? '' : 'Nothing planned for this day');
  showNote();

  const overdue = todos
    .filter(t => !t.done && t.deadline && t.deadline < today)
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  $('overdueBox').hidden = overdue.length === 0;
  fillList(
    $('overdueList'),
    overdue.map(t =>
      taskRow(t, {
        sub: pretty(t.deadline, { day: 'numeric', month: 'short' }),
        subLate: true,
        action: {
          label: 'Move here',
          title: 'Move the deadline to the selected day',
          run: () => {
            t.deadline = selected;
            save();
            render();
          }
        }
      })
    )
  );

  const nodate = todos.filter(t => !t.done && !t.deadline);
  $('nodateBox').hidden = nodate.length === 0;
  fillList(
    $('nodateList'),
    nodate.map(t =>
      taskRow(t, {
        action: {
          label: 'Plan here',
          title: 'Give this task the selected day as its deadline',
          run: () => {
            t.deadline = selected;
            save();
            render();
          }
        }
      })
    )
  );
}

// ---------- note for the selected day ----------
let noteDay = null;
let noteTimer = null;

function flushNote() {
  clearTimeout(noteTimer);
  noteTimer = null;
  if (noteDay === null) return;
  const text = $('note').value;
  if ((notes[noteDay] || '') === text) return;
  if (text.trim()) notes[noteDay] = text;
  else delete notes[noteDay];
  window.api.setNote(noteDay, text);
  renderGrid(); // the dot on the day
}

function showNote() {
  if (noteDay === selected && document.activeElement === $('note')) return; // do not disturb typing
  if (noteDay !== selected) flushNote();
  noteDay = selected;
  $('note').value = notes[selected] || '';
}

$('note').addEventListener('input', () => {
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 600);
});
$('note').addEventListener('blur', flushNote);

function render() {
  renderGrid();
  renderSide();
  landedId = null;
}

// ---------- controls ----------
$('dow').innerHTML = DOW.map(d => '<div>' + d + '</div>').join('');

$('prev').onclick = () => {
  viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
  renderGrid();
};
$('next').onclick = () => {
  viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
  renderGrid();
};
$('today').onclick = () => {
  viewMonth = firstOfMonth(new Date());
  selected = todayKey();
  render();
};

$('addInput').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const v = e.target.value.trim();
  if (!v) return;
  todos.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: v,
    done: false,
    doneAt: null,
    deadline: selected
  });
  e.target.value = '';
  save();
  render();
});

// the widget changed something
window.api.onTodosChanged(list => {
  todos = list || [];
  render();
});

window.api.onEventsChanged(list => {
  events = list || [];
  indexEvents();
  render();
});
window.api.onNotesChanged(n => {
  notes = n || {};
  render();
});

Promise.all([window.api.load(), window.api.getEvents(), window.api.getNotes()]).then(([t, ev, n]) => {
  todos = t || [];
  events = ev || [];
  notes = n || {};
  indexEvents();
  render();
});

// ---------- Google Calendar sync settings ----------
const dlg = $('settings');
const say = (el, text, bad) => {
  el.textContent = text;
  el.classList.toggle('err', !!bad);
};
// errors from the main process come wrapped ("Error invoking remote method ..."): keep just the message
const clean = e => String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

function showConfig(c) {
  if (!c) return;
  const st = c.status || {};
  say($('urlState'), !c.hasUrl ? 'No link saved yet.' : st.google && st.google !== 'ok' ? st.google : 'Link saved on this computer.', c.hasUrl && st.google && st.google !== 'ok');
  $('holOn').checked = c.holidays.enabled;
  if (document.activeElement !== $('holUrl')) $('holUrl').value = c.holidays.url;
  say($('holState'), !c.holidays.enabled ? '' : st.holiday && st.holiday !== 'ok' ? st.holiday : '', st.holiday && st.holiday !== 'ok');
  $('syncNow').disabled = !!c.syncing;
  const when = c.fetchedAt ? new Date(c.fetchedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  say($('syncState'), c.syncing ? 'Syncing...' : when ? 'Last synced ' + when : 'Not synced yet');
}

async function run(promise) {
  try {
    showConfig(await promise);
  } catch (e) {
    say($('urlState'), clean(e), true);
  }
}

$('gear').onclick = () => {
  window.api.getCalConfig().then(showConfig);
  dlg.showModal();
};
$('closeSettings').onclick = () => {
  $('urlInput').value = '';
  dlg.close();
};
const saveLink = () => {
  const v = $('urlInput').value.trim();
  if (!v) return say($('urlState'), 'Paste the link first.', true);
  $('urlInput').value = ''; // do not leave the secret sitting in the page
  say($('urlState'), 'Saving...');
  run(window.api.setCalConfig({ url: v }));
};
$('saveUrl').onclick = saveLink;
// pressing Enter in the box saves too, so a pasted link is not silently lost
$('urlInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') saveLink();
});
$('removeUrl').onclick = () => run(window.api.setCalConfig({ url: '' }));
$('holOn').onchange = e => run(window.api.setCalConfig({ holidaysEnabled: e.target.checked }));
$('saveHol').onclick = () => run(window.api.setCalConfig({ holidaysUrl: $('holUrl').value }));
// a link that was pasted but not saved yet is saved first (saving also syncs)
$('syncNow').onclick = () => ($('urlInput').value.trim() ? saveLink() : run(window.api.syncNow()));
window.api.onCalStatus(c => {
  if (dlg.open) showConfig(c);
});

// open the small desktop todo box
document.getElementById('openWidget').onclick = () => window.api.openWidget();
