// Safe storage for the one data file (todos, notes, settings, calendar cache).
//
//  * Saving writes a temporary file first and then swaps it in, so a crash or power cut
//    in the middle of a save cannot leave a half-written data.json.
//  * Once per day, before the first save, the current file is copied to backups/data-YYYY-MM-DD.json.
//    Only the newest KEEP_BACKUPS copies are kept; older ones are deleted automatically.
//  * If data.json exists but cannot be read, the newest readable backup is restored and the damaged
//    file is kept aside as data.corrupt-<time>.json instead of being silently replaced by an empty list.
const fs = require('fs');
const path = require('path');

const KEEP_BACKUPS = 7;
const KEEP_CORRUPT = 3;

const pad = n => String(n).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const empty = () => ({ todos: [], bounds: null, settings: {} });

// dir: folder that holds data.json. onProblem(kind, detail): 'restored' | 'lost', called when the file was damaged.
function create(dir, onProblem) {
  const file = path.join(dir, 'data.json');
  const backupDir = path.join(dir, 'backups');
  let backedUpDay = null;

  const parse = p => {
    const d = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('not a data file');
    return d;
  };

  const list = (folder, pattern) => {
    try {
      return fs.readdirSync(folder).filter(n => pattern.test(n)).sort();
    } catch {
      return [];
    }
  };
  const backups = () => list(backupDir, /^data-\d{4}-\d{2}-\d{2}\.json$/);

  const prune = (folder, names, keep) => {
    for (const n of names.slice(0, Math.max(0, names.length - keep))) {
      try {
        fs.unlinkSync(path.join(folder, n));
      } catch {}
    }
  };

  function save(data) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    try {
      fs.renameSync(tmp, file);
    } catch {
      // another program (e.g. antivirus) is holding the file for a moment: fall back to a plain write
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
      try {
        fs.unlinkSync(tmp);
      } catch {}
    }
  }

  function backupOncePerDay() {
    const today = dayKey(new Date());
    if (backedUpDay === today) return;
    backedUpDay = today;
    try {
      const target = path.join(backupDir, 'data-' + today + '.json');
      if (fs.existsSync(target) || !fs.existsSync(file)) return;
      parse(file); // never back up a damaged file
      fs.mkdirSync(backupDir, { recursive: true });
      fs.copyFileSync(file, target);
      prune(backupDir, backups(), KEEP_BACKUPS);
    } catch {}
  }

  function recover() {
    // keep the damaged file aside so nothing is thrown away
    try {
      fs.renameSync(file, path.join(dir, 'data.corrupt-' + Date.now() + '.json'));
      prune(dir, list(dir, /^data\.corrupt-\d+\.json$/), KEEP_CORRUPT);
    } catch {}
    for (const name of backups().reverse()) {
      try {
        const data = parse(path.join(backupDir, name));
        save(data);
        if (onProblem) onProblem('restored', name.slice(5, 15));
        return data;
      } catch {}
    }
    if (onProblem) onProblem('lost', '');
    return empty();
  }

  function read() {
    if (!fs.existsSync(file)) return empty(); // first run
    try {
      return parse(file);
    } catch {
      return recover();
    }
  }

  function write(data) {
    backupOncePerDay();
    save(data);
  }

  return { read, write };
}

module.exports = { create, KEEP_BACKUPS };
