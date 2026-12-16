import { openSqliteStore } from '../open-sqlite-store.ts';

// A separate writer process for the store's tests. `crash` commits one row and kills itself
// without closing. `hold` keeps the store open until its parent kills it. Each prints its outcome
// on one line.
const [path, mode] = process.argv.slice(2);

if (path === undefined || (mode !== 'crash' && mode !== 'hold')) {
  throw new Error('usage: run-store-writer.ts <path> crash|hold');
}

const opened = openSqliteStore(path);

if (opened.kind !== 'opened') {
  process.stdout.write(`${opened.kind}\n`);
  process.exit(1);
}

if (mode === 'crash') {
  opened.store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY, label TEXT NOT NULL)');

    sql.run(
      'INSERT INTO demo_items (id, label) VALUES (?, ?)',
      'item-1',
      'committed before the crash',
    );
  });

  process.stdout.write('committed\n');
  process.kill(process.pid, 'SIGKILL');
}

// bun:sqlite closes a connection once nothing references it, which drops the writer lock. The
// interval keeps the store referenced, and a full collection after this module has run makes a
// lost reference fail the tests that need the lock held.
setInterval(() => {
  void opened.store;
}, 60_000);

setTimeout(() => {
  Bun.gc(true);
  process.stdout.write('holding\n');
}, 0);
