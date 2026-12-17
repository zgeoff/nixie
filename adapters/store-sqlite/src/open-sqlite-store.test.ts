import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrationRunnerCases, storeContractCases } from '@heynixie/storage/test-utils';
import { openSqliteStore } from './open-sqlite-store.ts';
import { openTestStore } from './test-utils/open-test-store.ts';

test.each(storeContractCases)('#openSqliteStore $name', (storeCase) => {
  storeCase.run(openTestStore);
});

test.each(migrationRunnerCases)('#openSqliteStore $name', (runnerCase) => {
  runnerCase.run(openTestStore);
});

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'store-sqlite-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'store.db');

  return {
    folder,
    path,
    open: () => {
      const opened = openSqliteStore(path);

      if (opened.kind === 'opened') {
        onTestFinished(() => {
          opened.store.close();
        });
      }

      return opened;
    },
    openStore: () => {
      const opened = openSqliteStore(path);

      if (opened.kind !== 'opened') {
        throw new Error(`the store did not open: ${opened.kind}`);
      }

      onTestFinished(() => {
        opened.store.close();
      });

      return opened.store;
    },

    // A plain read-only connection with no store, such as an operator would open.
    openReader: () => {
      const reader = new Database(path, { readonly: true });

      onTestFinished(() => {
        reader.close();
      });

      return reader;
    },
    startWriter: async (mode: 'crash' | 'hold') => {
      const child = Bun.spawn(
        [process.execPath, join(import.meta.dir, 'test-utils/run-store-writer.ts'), path, mode],
        {
          stdout: 'pipe',
          stderr: 'inherit',
        },
      );

      onTestFinished(() => {
        child.kill('SIGKILL');
      });

      // The writer prints one line once it has committed or taken the lock, then keeps running.
      const decoder = new TextDecoder();

      let output = '';

      for await (const chunk of child.stdout) {
        output += decoder.decode(chunk, { stream: true });

        if (output.includes('\n')) {
          break;
        }
      }

      const firstLine = output.split('\n')[0] ?? '';

      return {
        firstLine,
        kill: async () => {
          child.kill('SIGKILL');

          await child.exited;
        },
      };
    },
  };
}

test('it keeps a transaction committed before the writer process was killed', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('crash');

  await writer.kill();

  const store = ctx.openStore();

  expect(writer.firstLine).toBe('committed');

  expect(store.transaction((sql) => sql.all('SELECT id, label FROM demo_items'))).toStrictEqual([
    { id: 'item-1', label: 'committed before the crash' },
  ]);
});

test('it returns locked while another process holds the store', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('hold');

  expect(writer.firstLine).toBe('holding');
  expect(ctx.open()).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it opens the store once the process that held it has died', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('hold');

  expect(writer.firstLine).toBe('holding');

  await writer.kill();

  expect(ctx.open()).toMatchObject({ kind: 'opened' });
});

test('it returns locked for a second open in the same process', () => {
  const ctx = setupTest();

  ctx.openStore();

  expect(ctx.open()).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it opens the store again after the first holder closes it', () => {
  const ctx = setupTest();

  ctx.openStore().close();

  expect(ctx.open()).toMatchObject({ kind: 'opened' });
});

test('it returns unreadable for a file that is not a database', () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'these bytes are not a database file, only plain text that fills a page');

  expect(ctx.open()).toStrictEqual({
    kind: 'unreadable',
    path: ctx.path,
    reason: expect.any(String),
  });
});

test.each([':memory:', '', 'file:demo.db?mode=memory'])(
  'it returns unreadable for the path "%s", which is no plain file',
  (path) => {
    expect(openSqliteStore(path)).toStrictEqual({
      kind: 'unreadable',
      path,
      reason: expect.any(String),
    });
  },
);

test('it returns unreadable for a path in a folder that does not exist', () => {
  const ctx = setupTest();
  const path = join(ctx.path, 'missing', 'store.db');

  expect(openSqliteStore(path)).toStrictEqual({
    kind: 'unreadable',
    path,
    reason: expect.any(String),
  });
});

test('it leaves the file in WAL mode with secure delete and foreign keys on', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const pragmas = store.transaction((sql) => ({
    journal: sql.get('PRAGMA journal_mode'),
    secureDelete: sql.get('PRAGMA secure_delete'),
    synchronous: sql.get('PRAGMA synchronous'),
    foreignKeys: sql.get('PRAGMA foreign_keys'),
  }));

  expect(pragmas).toStrictEqual({
    journal: { journal_mode: 'wal' },
    secureDelete: { secure_delete: 1 },
    synchronous: { synchronous: 2 },
    foreignKeys: { foreign_keys: 1 },
  });
});

test('it lets a read-only connection read committed rows while the store stays open', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');
  });

  expect(ctx.openReader().query('SELECT id FROM demo_items').all()).toStrictEqual([
    { id: 'item-1' },
  ]);
});

test('it hides an open transaction from a reader until it commits', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

  const reader = ctx.openReader();

  const seenDuring = store.transaction((sql) => {
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');

    return reader.query('SELECT id FROM demo_items').all();
  });

  expect({
    during: seenDuring,
    after: reader.query('SELECT id FROM demo_items').all(),
  }).toStrictEqual({
    during: [],
    after: [{ id: 'item-1' }],
  });
});

test('it throws and keeps no write when a statement makes the engine roll back the transaction', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'existing');
  });

  const run = () => {
    store.transaction((sql) => {
      sql.run('INSERT INTO demo_items (id) VALUES (?)', 'before');

      try {
        sql.run('INSERT OR ROLLBACK INTO demo_items (id) VALUES (?)', 'existing');
      } catch {
        // Work that swallows the failure must still not write outside the transaction.
      }

      sql.run('INSERT INTO demo_items (id) VALUES (?)', 'after');
    });
  };

  expect(run).toThrow('the database rolled back the transaction');

  expect(ctx.openReader().query('SELECT id FROM demo_items ORDER BY id').all()).toStrictEqual([
    { id: 'existing' },
  ]);
});

test('it throws when work swallows an engine rollback and returns normally', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) =>
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY ON CONFLICT ROLLBACK)'),
  );

  const run = () =>
    store.transaction((sql) => {
      sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');

      try {
        sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');
      } catch {
        // Swallowed on purpose.
      }

      return 'returned';
    });

  expect(run).toThrow('the database rolled back the transaction');
  expect(ctx.openReader().query('SELECT id FROM demo_items').all()).toStrictEqual([]);
});

test('it refuses text holding two statements and runs neither', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const run = () =>
    store.transaction((sql) =>
      sql.run('CREATE TABLE demo_a (id TEXT); CREATE TABLE demo_b (id TEXT)'),
    );

  expect(run).toThrow('a call runs exactly one statement');
  expect(store.transaction((sql) => store.readCatalog(sql))).toStrictEqual([]);
});

test('it runs a trigger whose body holds several statements as one statement', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const count = store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
    sql.run('CREATE TABLE demo_audit (id TEXT)');

    sql.run(
      'CREATE TRIGGER demo_items_audit AFTER INSERT ON demo_items BEGIN INSERT INTO demo_audit VALUES (new.id); INSERT INTO demo_audit VALUES (new.id); END',
    );

    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');

    return sql.get('SELECT count(*) AS count FROM demo_audit');
  });

  expect(count).toStrictEqual({ count: 2 });
});

test('it rolls back a savepoint whose work returns a promise and keeps the outer writes', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

  const refusal = store.transaction((sql) => {
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'outer');

    try {
      void sql.savepoint((inner) => {
        inner.run('INSERT INTO demo_items (id) VALUES (?)', 'inner');

        return Promise.resolve();
      });

      return 'no refusal';
    } catch (error) {
      return error instanceof Error ? error.message : 'unknown';
    }
  });

  expect(refusal).toBe('a savepoint must be synchronous');

  expect(ctx.openReader().query('SELECT id FROM demo_items').all()).toStrictEqual([
    { id: 'outer' },
  ]);
});

test('it refuses a write that async work makes after its transaction ended', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

  let lateWrite: Promise<unknown> = Promise.resolve();

  expect(() =>
    store.transaction((sql) => {
      lateWrite = (async () => {
        await Promise.resolve();

        sql.run('INSERT INTO demo_items (id) VALUES (?)', 'late');
      })();

      return lateWrite;
    }),
  ).toThrow('a transaction must be synchronous');

  expect(lateWrite).rejects.toThrow('this transaction has ended');
  expect(ctx.openReader().query('SELECT id FROM demo_items').all()).toStrictEqual([]);
});

test('it refuses close inside a transaction and stays usable', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const run = () => {
    store.transaction(() => {
      store.close();
    });
  };

  expect(run).toThrow('the store cannot close inside a transaction');
  expect(store.transaction((sql) => sql.get('SELECT 1 AS one'))).toStrictEqual({ one: 1 });
});

test('it refuses scrub while a reader holds the write-ahead log', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
    sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');
  });

  const reader = ctx.openReader();

  reader.run('BEGIN');
  reader.query('SELECT id FROM demo_items').all();
  store.transaction((sql) => sql.run('DELETE FROM demo_items'));

  expect(() => {
    store.scrub();
  }).toThrow('a reader kept the write-ahead log from being cleared');
});

test('it refuses a handle from another store in readCatalog', () => {
  const ctx = setupTest();
  const other = setupTest();
  const store = ctx.openStore();
  const otherStore = other.openStore();
  const run = () => otherStore.transaction((sql) => store.readCatalog(sql));

  expect(run).toThrow('this handle belongs to another store');
});

test('it reads an integer as a number when a number holds it exactly, and as a bigint otherwise', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const row = store.transaction((sql) =>
    sql.get('SELECT ? AS small, ? AS large, ? AS real', 42n, 2n ** 62n, 1.5),
  );

  expect(row).toStrictEqual({ small: 42, large: 4_611_686_018_427_387_904n, real: 1.5 });
});

test('it scrubs after reads that matched several rows', () => {
  const ctx = setupTest();
  const store = ctx.openStore();
  const marker = 'scrub-after-get-5b1e0c7a';

  store.transaction((sql) => {
    sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY, body TEXT NOT NULL)');

    sql.run(
      'INSERT INTO demo_items (id, body) VALUES (?, ?), (?, ?)',
      'item-1',
      marker,
      'item-2',
      marker,
    );
  });

  store.transaction((sql) => sql.get('SELECT body FROM demo_items'));
  store.transaction((sql) => sql.run('DELETE FROM demo_items'));
  store.scrub();

  const files = [ctx.path, `${ctx.path}-wal`].filter((file) => existsSync(file));

  expect(files.filter((file) => readFileSync(file).includes(marker))).toStrictEqual([]);
});

test('it returns locked for a second open through a symlink to the store file', () => {
  const ctx = setupTest();

  ctx.openStore();

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  expect(openSqliteStore(link)).toStrictEqual({ kind: 'locked', path: link });
});

test('it returns locked for an open by the real path while a symlink holds the store', () => {
  const ctx = setupTest();

  ctx.openStore().close();

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  const holder = openTestStore(link);

  onTestFinished(() => {
    holder.close();
  });

  expect(openSqliteStore(ctx.path)).toStrictEqual({ kind: 'locked', path: ctx.path });
});

test('it returns locked for a second open through a symlinked folder', () => {
  const ctx = setupTest();

  ctx.openStore();

  symlinkSync(ctx.folder, join(ctx.folder, 'alias'));

  const aliased = join(ctx.folder, 'alias', 'store.db');

  expect(openSqliteStore(aliased)).toStrictEqual({ kind: 'locked', path: aliased });
});

test('it returns locked for a second open through another spelling of the path', () => {
  const ctx = setupTest();

  ctx.openStore();

  const spelled = `${ctx.folder}/./store.db`;

  expect(openSqliteStore(spelled)).toStrictEqual({ kind: 'locked', path: spelled });
});

test('it returns locked through a symlink while another process holds the store', async () => {
  const ctx = setupTest();

  const writer = await ctx.startWriter('hold');

  expect(writer.firstLine).toBe('holding');

  const link = join(ctx.folder, 'link.db');

  symlinkSync(ctx.path, link);

  expect(openSqliteStore(link)).toStrictEqual({ kind: 'locked', path: link });
});

test('it refuses a store file that has a second hard link', () => {
  const ctx = setupTest();

  ctx.openStore().close();

  linkSync(ctx.path, join(ctx.folder, 'other.db'));

  expect(openSqliteStore(ctx.path)).toStrictEqual({ kind: 'hard-linked', path: ctx.path });
});

test('it returns unreadable for a symlink whose target does not exist', () => {
  const ctx = setupTest();
  const link = join(ctx.folder, 'link.db');

  symlinkSync(join(ctx.folder, 'missing.db'), link);

  expect(openSqliteStore(link)).toStrictEqual({
    kind: 'unreadable',
    path: link,
    reason: expect.any(String),
  });
});

test('it runs a statement whose parameter name holds a semicolon', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  expect(store.transaction((sql) => sql.get('SELECT $tag(a;b) AS value', 7))).toStrictEqual({
    value: 7,
  });
});

test('it refuses a virtual table and creates nothing', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  const run = () =>
    store.transaction((sql) => sql.run('CREATE VIRTUAL TABLE demo_search USING fts5(body)'));

  expect(run).toThrow('a call cannot create a virtual table');
  expect(store.transaction((sql) => store.readCatalog(sql))).toStrictEqual([]);
});

test('it keeps secure delete on after work tries to turn it off and rolls back', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  try {
    store.transaction((sql) => {
      sql.run('PRAGMA secure_delete = OFF');
      throw new Error('roll back');
    });
  } catch {
    // The work fails either way; the test reads the setting it leaves behind.
  }

  expect(store.transaction((sql) => sql.get('PRAGMA secure_delete'))).toStrictEqual({
    secure_delete: 1,
  });
});

test('it attaches no database when work tries to attach one and rolls back', () => {
  const ctx = setupTest();
  const store = ctx.openStore();

  try {
    store.transaction((sql) => {
      sql.run("ATTACH DATABASE ':memory:' AS scratch");
      throw new Error('roll back');
    });
  } catch {
    // The work fails either way; the test reads the databases it leaves attached.
  }

  expect(
    store.transaction((sql) => sql.all('SELECT name FROM pragma_database_list')),
  ).toStrictEqual([{ name: 'main' }]);
});
