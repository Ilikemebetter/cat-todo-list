// A little 8-bit cat that sits on the top edge of the box.
// It does nothing until you click it. Click once and it wanders (walks, sits, naps).
// Click again and it stops. While it is stopped nothing is animating, so it costs no CPU.
(() => {
  const track = document.getElementById('catTrack');
  const cat = document.getElementById('cat');
  const flip = document.getElementById('flip');
  const bubble = document.getElementById('bubble');

  // ---------- the pixel art (edit the letters to redraw the cat) ----------
  // o = outline, f = fur, d = shaded fur, p = pink, e = eye. A dot is empty.
  const FRAMES = {
    stand: [
      '..........o...o.',
      '.o.......opooopo',
      'ofo......offfffo',
      'ofo.oooooofffefo',
      'ofoofffffffffffo',
      '.offffffffffffpo',
      '..offffffffffffo',
      '...offffffffooo.',
      '...offddooffdo..',
      '...offddooffdo..',
      '....oooo..ooo...',
    ],
    walk1: [
      '..........o...o.',
      '.o.......opooopo',
      'ofo......offfffo',
      'ofo.oooooofffefo',
      'ofoofffffffffffo',
      '.offffffffffffpo',
      '..offffffffffffo',
      '...offffffffooo.',
      '..offoddodoffo..',
      '..offoddodoffo..',
      '...oo.oo.o.oo...',
    ],
    walk2: [
      '..........o...o.',
      '.o.......opooopo',
      'ofo......offfffo',
      'ofo.oooooofffefo',
      'ofoofffffffffffo',
      '.offffffffffffpo',
      '..offffffffffffo',
      '...offffffffooo.',
      '...odoffoffodo..',
      '...odoffoffodo..',
      '....o.oo.oo.o...',
    ],
    sleep: [
      '................',
      '................',
      '................',
      '..........o...o.',
      '.........opooopo',
      '...ooooooofffffo',
      '..offffffffffffo',
      '.offffffffffeefo',
      'offfffffffffffpo',
      'ffoffffffffffffo',
      'oo.oooooooooooo.',
    ],
  };

  const PIXEL = 3; // size of one art pixel on screen
  const COLS = 16;
  const ROWS = 11;
  const CAT_W = COLS * PIXEL;

  function frameSVG(name, rows) {
    // merge neighbouring pixels of the same colour in a row into one rectangle
    let rects = '';
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const ch = row[x];
        if (ch === '.') { x++; continue; }
        let end = x;
        while (end + 1 < row.length && row[end + 1] === ch) end++;
        rects += '<rect class="' + ch + '" x="' + x * PIXEL + '" y="' + y * PIXEL + '" width="' + (end - x + 1) * PIXEL + '" height="' + PIXEL + '"/>';
        x = end + 1;
      }
    });
    return '<g class="frame f-' + name + '">' + rects + '</g>';
  }

  flip.innerHTML =
    '<svg width="' + COLS * PIXEL + '" height="' + ROWS * PIXEL + '" shape-rendering="crispEdges">' +
    Object.keys(FRAMES).map(k => frameSVG(k, FRAMES[k])).join('') +
    '</svg>';

  // ---------- behaviour ----------
  const SPEED = 26; // walking speed in px per second
  const SOUNDS = ['meow', 'mew', 'nya', 'purr'];

  let x = 0;
  let timer = null;
  let active = false; // false = standing still, true = wandering around
  let shown = true; // the "Show cat" switch in the tray menu

  const rnd = (a, b) => a + Math.random() * (b - a);
  const room = () => Math.max(0, track.clientWidth - CAT_W);
  const setState = s => { cat.dataset.state = s; };
  const face = dir => { flip.style.transform = dir < 0 ? 'scaleX(-1)' : ''; };

  function place(nx, ms) {
    // walk in whole art-pixel steps (3px at a time): it looks like an old game and
    // redraws about 9 times a second instead of 60, which keeps the CPU almost idle
    const steps = Math.max(1, Math.round(Math.abs(nx - x) / PIXEL));
    cat.style.transition = ms ? 'transform ' + ms + 'ms steps(' + steps + ', end)' : 'none';
    cat.style.transform = 'translateX(' + nx + 'px)';
    x = nx;
  }

  // stop wherever the cat is right now, even in the middle of a walk
  function freeze() {
    clearTimeout(timer);
    const current = new DOMMatrixReadOnly(getComputedStyle(cat).transform).m41;
    place(Math.min(Math.max(current, 0), room()), 0);
  }

  function next() {
    if (!active || document.hidden) return;
    const r = Math.random();
    if (r < 0.6) walk();
    else if (r < 0.85) idle(rnd(2500, 6000));
    else nap(rnd(8000, 18000));
  }

  function walk() {
    const max = room();
    let target = rnd(0, max);
    if (Math.abs(target - x) < 40) target = x < max / 2 ? max : 0; // always go somewhere you can see
    const ms = (Math.abs(target - x) / SPEED) * 1000;
    face(target > x ? 1 : -1);
    setState('walk');
    place(target, ms);
    timer = setTimeout(next, ms + 80);
  }

  function idle(ms) {
    setState('stand');
    timer = setTimeout(next, ms);
  }

  function nap(ms) {
    setState('sleep');
    timer = setTimeout(() => idle(1200), ms);
  }

  function say(text) {
    bubble.textContent = text;
    bubble.classList.toggle('left', x > room() / 2); // keep the bubble inside the window
    bubble.classList.add('show');
    setTimeout(() => bubble.classList.remove('show'), 1300);
  }

  function hop() {
    cat.classList.remove('hop');
    void cat.offsetWidth; // restart the animation
    cat.classList.add('hop');
  }

  function wake() {
    active = true;
    hop();
    say(SOUNDS[Math.floor(Math.random() * SOUNDS.length)]);
    next();
  }

  function rest() {
    active = false;
    freeze();
    setState('stand');
    hop();
    say('zzz');
  }

  cat.addEventListener('click', () => (active ? rest() : wake()));

  // nothing moves while the box is hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (active) { freeze(); setState('stand'); }
    } else if (active) {
      next();
    }
  });

  window.addEventListener('resize', () => place(Math.min(x, room()), 0));

  // a task was finished (in any window): hop and say something. Costs nothing while idle.
  window.catHop = () => {
    if (shown && !document.hidden) hop(); // a new task was added
  };
  const CHEERS = ['nya!', 'good job!', 'purr~', 'yay!'];
  window.catCheer = () => {
    if (!shown || document.hidden) return;
    hop();
    say(CHEERS[Math.floor(Math.random() * CHEERS.length)]);
  };

  // theme.js tells us whether the cat is switched on in the tray menu
  function applyCat(settings) {
    const on = settings.cat !== false;
    if (on === shown) return;
    shown = on;
    track.style.display = on ? '' : 'none';
    if (!on) { active = false; freeze(); setState('stand'); }
  }
  window.addEventListener('settings', e => applyCat(e.detail));
  if (window.currentSettings) applyCat(window.currentSettings); // settings may have arrived before this file loaded

  // first appearance: standing somewhere along the edge
  x = rnd(0, room());
  place(x, 0);
  setState('stand');
})();
