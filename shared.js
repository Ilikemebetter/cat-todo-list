// Small helpers shared by the widget, the calendar and the matrix page.
(() => {
  const DAY = 24 * 60 * 60 * 1000;

  // how urgent a task is, from its deadline: done | none | late | today | tomorrow | soon (within a week) | later
  function urgency(t) {
    if (t.done) return 'done';
    if (!t.deadline) return 'none';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((new Date(t.deadline + 'T00:00:00') - today) / DAY);
    if (diff < 0) return 'late';
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    return diff <= 7 ? 'soon' : 'later';
  }

  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const CONFETTI = ['#f4a6b8', '#f0a05a', '#e6c24a', '#6fbf93', '#8ab4e6', '#a08be0'];

  // A short burst of coloured dots from an element. Plain CSS animation on 9 tiny elements that remove themselves
  // after 0.7 s, so it only costs anything at the moment a task is ticked.
  function burst(el) {
    if (calm()) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const angle = (Math.PI * 2 * i) / n + Math.random() * 0.5;
      const dist = 18 + Math.random() * 14;
      const dot = document.createElement('span');
      dot.className = 'burst-dot';
      dot.style.cssText =
        'left:' + cx + 'px;top:' + cy + 'px;background:' + CONFETTI[i % CONFETTI.length] +
        ';--dx:' + Math.cos(angle) * dist + 'px;--dy:' + Math.sin(angle) * dist + 'px';
      document.body.appendChild(dot);
      setTimeout(() => dot.remove(), 700);
    }
  }

  // Ticks or un-ticks a task. Ticking shows a little celebration on the row first and redraws after it (0.38 s);
  // the change is saved straight away, so nothing is lost if the window is closed in between.
  function toggleDone(t, row, checkEl, save, render) {
    t.done = !t.done;
    t.doneAt = t.done ? Date.now() : null;
    save();
    if (t.done && !calm()) {
      row.classList.add('done', 'just');
      burst(checkEl);
      setTimeout(render, 380);
    } else {
      render();
    }
  }

  // Adds the colour classes from colors.css to an element that shows task t.
  // opts.stripe = false skips the urgency stripe, opts.tint = false skips the matrix-box tint.
  function colorize(el, t, opts = {}) {
    el.classList.add('lift', 'u-' + urgency(t));
    if (opts.stripe !== false) el.classList.add('stripe');
    if (opts.tint !== false && !t.done && /^q[1-4]$/.test(t.quadrant || '')) {
      el.classList.add('tint');
      el.dataset.q = t.quadrant;
    }
  }

  window.catdoit = { urgency, colorize, toggleDone, burst };
})();
