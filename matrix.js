// Eisenhower Matrix: drag task cards from the inbox into one of four boxes.
// A task keeps its place in the normal todo list; the matrix only sets task.quadrant.
const QUADRANTS = ['q1', 'q2', 'q3', 'q4'];

const $ = id => document.getElementById(id);

let todos = [];
let draggingId = null;
let landedId = null; // the card that was just dropped: it pops into place

const save = () => window.api.save(todos);

// ---------- dates ----------
const parseDay = s => new Date(s + 'T00:00:00');
const todayDate = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

function dueText(t) {
  if (!t.deadline) return null;
  const diff = Math.round((parseDay(t.deadline) - todayDate()) / 86400000);
  const label = parseDay(t.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const at = t.time ? ' · ' + t.time : ''; // set from the calendar's edit form
  if (diff < 0) return { text: label + ' · overdue' + at, cls: 'late' };
  if (diff === 0) return { text: 'Today' + at, cls: 'soon' };
  if (diff === 1) return { text: 'Tomorrow' + at, cls: 'soon' };
  return { text: label + at, cls: '' };
}

// ---------- cards ----------
function makeCard(t) {
  const li = document.createElement('li');
  li.className = 'card';
  li.draggable = true;
  li.dataset.id = t.id;
  window.catdoit.colorize(li, t, { stripe: false, tint: false }); // only sets the urgency colour; the card draws its own stripe
  if (t.id === landedId) li.classList.add('enter');

  const check = document.createElement('button');
  check.className = 'check';
  check.title = 'Mark as done';
  check.onclick = () => window.catdoit.toggleDone(t, li, check, save, render);

  const txt = document.createElement('div');
  txt.className = 'txt';
  txt.textContent = t.text;
  const due = dueText(t);
  if (due) {
    const sub = document.createElement('span');
    sub.className = 'sub ' + due.cls;
    sub.textContent = due.text;
    txt.appendChild(sub);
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

  li.append(check, txt, del);
  return li;
}

// earliest deadline first, tasks without a deadline last, otherwise keep the order they were added
function byDeadline(a, b) {
  if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
  if (a.deadline) return -1;
  if (b.deadline) return 1;
  return 0;
}

function fill(zone, items) {
  zone.innerHTML = '';
  items.sort(byDeadline).forEach(t => zone.appendChild(makeCard(t)));
}

function render() {
  const open = todos.filter(t => !t.done);
  const loose = open.filter(t => !QUADRANTS.includes(t.quadrant));
  fill($('inbox'), loose);
  $('inboxCount').textContent = loose.length;

  for (const q of QUADRANTS) {
    const items = open.filter(t => t.quadrant === q);
    fill(document.querySelector('.dz[data-q="' + q + '"]'), items);
    $('c-' + q).textContent = items.length;
    document.querySelector('.quad[data-q="' + q + '"]').classList.toggle('has', items.length > 0);
  }
  landedId = null;
}

// ---------- drag and drop ----------
const zoneOf = el => {
  const dz = el.closest('.dz');
  if (dz) return dz;
  const box = el.closest('.quad');
  return box ? box.querySelector('.dz') : null; // dropping on the box header or padding still counts
};

const clearOver = () => document.querySelectorAll('.dz.over').forEach(z => z.classList.remove('over'));

document.addEventListener('dragstart', e => {
  const card = e.target.closest && e.target.closest('.card');
  if (!card) return;
  draggingId = card.dataset.id;
  card.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggingId);
});

document.addEventListener('dragend', () => {
  draggingId = null;
  document.querySelectorAll('.card.dragging').forEach(c => c.classList.remove('dragging'));
  clearOver();
});

document.addEventListener('dragover', e => {
  if (!draggingId) return;
  const zone = zoneOf(e.target);
  if (!zone) return;
  e.preventDefault(); // allow the drop
  e.dataTransfer.dropEffect = 'move';
  if (!zone.classList.contains('over')) {
    clearOver();
    zone.classList.add('over');
  }
});

document.addEventListener('drop', e => {
  if (!draggingId) return;
  const zone = zoneOf(e.target);
  if (!zone) return;
  e.preventDefault();
  const task = todos.find(t => t.id === draggingId);
  if (task) {
    task.quadrant = zone.dataset.q || null; // the inbox has data-q="" which means "no box"
    landedId = task.id;
    save();
  }
  draggingId = null;
  clearOver();
  render();
});

// ---------- adding tasks ----------
function addTask(text, quadrant) {
  const v = text.trim();
  if (!v) return;
  todos.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: v,
    done: false,
    doneAt: null,
    deadline: null,
    quadrant: quadrant || null
  });
  save();
  render();
}

$('addInbox').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  addTask(e.target.value, null);
  e.target.value = '';
});

document.querySelectorAll('.qadd').forEach(input =>
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    addTask(input.value, input.dataset.q);
    input.value = '';
  })
);

// ---------- sync with the widget and calendar ----------
window.api.onTodosChanged(list => {
  todos = list || [];
  render();
});

window.api.load().then(data => {
  todos = data || [];
  render();
});

// open the small desktop todo box
document.getElementById('openWidget').onclick = () => window.api.openWidget();
