const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { create } = require('../store');

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'catdoit-store-'));

test('first run starts empty and a save leaves no temp file or backup', () => {
  const dir = fresh();
  const s = create(dir);
  assert.deepStrictEqual(s.read().todos, []);
  s.write({ todos: [{ id: 'a' }] });
  assert.strictEqual(s.read().todos.length, 1);
  assert(!fs.existsSync(path.join(dir, 'data.json.tmp')));
  assert(!fs.existsSync(path.join(dir, 'backups')), 'nothing to back up on the first write');
});

test('one backup per day, holding the state from before the first save of the day', () => {
  const dir = fresh();
  create(dir).write({ todos: [{ id: 'a' }] });
  const s = create(dir); // a new instance = the app was restarted
  s.write({ todos: [{ id: 'a' }, { id: 'b' }] });
  s.write({ todos: [1, 2, 3] });
  const backup = JSON.parse(fs.readFileSync(path.join(dir, 'backups', 'data-' + today + '.json')));
  assert.strictEqual(backup.todos.length, 1);
});

test('only the newest 7 backups are kept', () => {
  const dir = fresh();
  create(dir).write({ todos: [] });
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  for (let i = 1; i <= 10; i++) fs.writeFileSync(path.join(dir, 'backups', 'data-2026-10-' + pad(i) + '.json'), '{"todos":[]}');
  create(dir).write({ todos: [1] });
  const left = fs.readdirSync(path.join(dir, 'backups')).sort();
  assert.strictEqual(left.length, 7);
  assert.strictEqual(left[0], 'data-2026-10-05.json');
  assert.strictEqual(left[6], 'data-' + today + '.json');
});

test('a damaged data file is restored from the newest backup and kept aside', () => {
  const dir = fresh();
  fs.mkdirSync(path.join(dir, 'backups'));
  fs.writeFileSync(path.join(dir, 'backups', 'data-2026-10-01.json'), '{"todos":[1,2,3]}');
  fs.writeFileSync(path.join(dir, 'data.json'), '{"todos":[{"id":"a"');
  const events = [];
  const s = create(dir, (kind, day) => events.push(kind + ':' + day));
  assert.strictEqual(s.read().todos.length, 3);
  assert.deepStrictEqual(events, ['restored:2026-10-01']);
  assert.strictEqual(fs.readdirSync(dir).filter(n => n.startsWith('data.corrupt-')).length, 1);
  s.read();
  assert.strictEqual(events.length, 1, 'recovery is reported once');
});

test('a damaged file is never copied into the backups', () => {
  const dir = fresh();
  fs.writeFileSync(path.join(dir, 'data.json'), 'garbage');
  create(dir).write({ todos: ['x'] });
  assert(!fs.existsSync(path.join(dir, 'backups')));
});

test('damaged file and no backup: starts empty, reports it, keeps the damaged copy', () => {
  const dir = fresh();
  fs.writeFileSync(path.join(dir, 'data.json'), 'garbage');
  const events = [];
  const s = create(dir, kind => events.push(kind));
  assert.deepStrictEqual(s.read().todos, []);
  assert.deepStrictEqual(events, ['lost']);
  assert.strictEqual(fs.readdirSync(dir).filter(n => n.startsWith('data.corrupt-')).length, 1);
});
