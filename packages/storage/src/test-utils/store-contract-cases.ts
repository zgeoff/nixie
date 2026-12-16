import { expect, onTestFinished } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import type { Store } from '../types.ts';
import { createStorePath } from './create-store-path.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

// The cases every Store adapter must pass. Run each one from the adapter's own test file with
// test.each, passing the adapter's opener.
export const storeContractCases: readonly StoreCase[] = [
  {
    name: `it keeps a committed row across a close and a reopen`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const first = ctx.open();

      first.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY, label TEXT NOT NULL)');
        sql.run('INSERT INTO demo_items (id, label) VALUES (?, ?)', 'item-1', 'kettle');
      });

      first.close();

      const rows = ctx.open().transaction((sql) => sql.all('SELECT id, label FROM demo_items'));

      expect(rows).toStrictEqual([{ id: 'item-1', label: 'kettle' }]);
    },
  },

  {
    name: `it rolls back rows and schema changes when the work throws, and rethrows`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

      const run = () =>
        store.transaction((sql) => {
          sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1');
          sql.run('CREATE TABLE demo_extra (id TEXT)');
          throw new Error('stop here');
        });

      expect(run).toThrow('stop here');

      expect(
        store.transaction((sql) => ({
          items: sql.all('SELECT id FROM demo_items'),
          tables: store
            .readCatalog(sql)
            .map((entry) => entry.name)
            .toSorted(),
        })),
      ).toStrictEqual({ items: [], tables: ['demo_items'] });
    },
  },

  {
    name: `it refuses work that returns a promise and rolls back its writes`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

      const run = () =>
        store.transaction((sql) =>
          Promise.resolve(sql.run('INSERT INTO demo_items (id) VALUES (?)', 'item-1')),
        );

      expect(run).toThrow();
      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([]);
    },
  },

  {
    name: `it refuses a nested transaction`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();
      const run = () => store.transaction(() => store.transaction(() => 1));

      expect(run).toThrow();
    },
  },

  {
    name: `it refuses every call on a handle after its transaction ends`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const kept = store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');

        return sql;
      });

      const run = () => kept.run('INSERT INTO demo_items (id) VALUES (?)', 'late');

      expect(run).toThrow();
      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([]);
    },
  },

  ...[
    'BEGIN',
    'BEGIN IMMEDIATE',
    'COMMIT',
    'END',
    'ROLLBACK',
    'SAVEPOINT demo',
    'RELEASE demo',
    'rollback',
  ].map((statement): StoreCase => ({
    name: `it refuses the raw transaction statement ${statement}`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();
      const run = () => store.transaction((sql) => sql.run(statement));

      expect(run).toThrow();
    },
  })),

  {
    name: `it rolls back only the savepoint's writes when the savepoint throws`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

      store.transaction((sql) => {
        sql.run('INSERT INTO demo_items (id) VALUES (?)', 'outer');

        expect(() =>
          sql.savepoint((inner) => {
            inner.run('INSERT INTO demo_items (id) VALUES (?)', 'inner');
            throw new Error('inner failed');
          }),
        ).toThrow('inner failed');
      });

      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([
        { id: 'outer' },
      ]);
    },
  },

  {
    name: `it commits a savepoint's writes with the transaction`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

      const value = store.transaction((sql) =>
        sql.savepoint((inner) =>
          inner.savepoint(
            (deeper) => deeper.run('INSERT INTO demo_items (id) VALUES (?)', 'deep').changes,
          ),
        ),
      );

      expect(value).toBe(1);

      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([
        { id: 'deep' },
      ]);
    },
  },

  {
    name: `it refuses the outer handle while a savepoint is open`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)'));

      const run = () =>
        store.transaction((sql) =>
          sql.savepoint(() => sql.run('INSERT INTO demo_items (id) VALUES (?)', 'outer')),
        );

      expect(run).toThrow();
      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([]);
    },
  },

  {
    name: `it refuses a savepoint handle after the savepoint ends`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const run = () => {
        store.transaction((sql) => {
          const kept = sql.savepoint((inner) => inner);

          kept.run('CREATE TABLE demo_late (id TEXT)');
        });
      };

      expect(run).toThrow();
    },
  },

  {
    name: `it returns a blob byte for byte`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const bytes = new Uint8Array([0, 1, 2, 254, 255, 0, 7]);

      const row = store.transaction((sql) => {
        sql.run('CREATE TABLE demo_blobs (id TEXT PRIMARY KEY, body BLOB NOT NULL)');
        sql.run('INSERT INTO demo_blobs (id, body) VALUES (?, ?)', 'blob-1', bytes);

        return sql.get('SELECT body FROM demo_blobs WHERE id = ?', 'blob-1');
      });

      expect(row).toStrictEqual({ body: new Uint8Array([0, 1, 2, 254, 255, 0, 7]) });
    },
  },

  {
    name: `it reports the changed row count from run`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const changes = store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY, done INTEGER NOT NULL)');
        sql.run('INSERT INTO demo_items (id, done) VALUES (?, 0), (?, 0), (?, 1)', 'a', 'b', 'c');

        return sql.run('UPDATE demo_items SET done = 1 WHERE done = 0').changes;
      });

      expect(changes).toBe(2);
    },
  },

  {
    name: `it refuses text that holds more than one statement`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const run = () =>
        store.transaction((sql) =>
          sql.run('CREATE TABLE demo_a (id TEXT); CREATE TABLE demo_b (id TEXT)'),
        );

      expect(run).toThrow();
      expect(store.transaction((sql) => store.readCatalog(sql))).toStrictEqual([]);
    },
  },

  {
    name: `it throws from transaction when a statement ends the transaction, even if the work caught the error`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');
        sql.run('INSERT INTO demo_items (id) VALUES (?)', 'first');
      });

      const run = () =>
        store.transaction((sql) => {
          sql.run('INSERT INTO demo_items (id) VALUES (?)', 'second');

          try {
            sql.run('INSERT OR ROLLBACK INTO demo_items (id) VALUES (?)', 'first');
          } catch {
            return 'caught';
          }

          return 'not reached';
        });

      expect(run).toThrow();

      expect(store.transaction((sql) => sql.all('SELECT id FROM demo_items'))).toStrictEqual([
        { id: 'first' },
      ]);
    },
  },

  {
    name: `it returns an integer beyond the safe range as an exact bigint`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const row = store.transaction((sql) => {
        sql.run(
          'CREATE TABLE demo_counts (id TEXT PRIMARY KEY, total INTEGER NOT NULL, small INTEGER NOT NULL)',
        );

        sql.run(
          'INSERT INTO demo_counts (id, total, small) VALUES (?, ?, ?)',
          'count-1',
          2n ** 62n,
          42,
        );

        return sql.get('SELECT total, small FROM demo_counts');
      });

      expect(row).toStrictEqual({ total: 2n ** 62n, small: 42 });
    },
  },

  {
    name: `it lists tables, indexes, views and triggers with their table and definition`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const catalog = store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY, label TEXT)');
        sql.run('CREATE INDEX demo_items_label ON demo_items (label)');
        sql.run('CREATE TRIGGER demo_items_guard BEFORE DELETE ON demo_items BEGIN SELECT 1; END');
        sql.run('CREATE VIEW demo_labels AS SELECT label FROM demo_items');

        return store
          .readCatalog(sql)
          .map((entry) => ({ type: entry.type, name: entry.name, table: entry.table }));
      });

      expect(catalog.toSorted((left, right) => left.name.localeCompare(right.name))).toStrictEqual([
        { type: 'table', name: 'demo_items', table: 'demo_items' },
        { type: 'trigger', name: 'demo_items_guard', table: 'demo_items' },
        { type: 'index', name: 'demo_items_label', table: 'demo_items' },
        { type: 'view', name: 'demo_labels', table: 'demo_labels' },
      ]);
    },
  },

  {
    name: `it enforces foreign keys`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => {
        sql.run('CREATE TABLE demo_lists (id TEXT PRIMARY KEY)');

        sql.run(
          'CREATE TABLE demo_entries (id TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES demo_lists (id))',
        );
      });

      const run = () =>
        store.transaction((sql) =>
          sql.run('INSERT INTO demo_entries (id, list_id) VALUES (?, ?)', 'entry-1', 'missing'),
        );

      expect(run).toThrow();
    },
  },

  {
    name: `it shows an altered table as a changed definition`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const before = store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id TEXT PRIMARY KEY)');

        return store.readCatalog(sql);
      });

      const after = store.transaction((sql) => {
        sql.run('ALTER TABLE demo_items ADD COLUMN label TEXT');

        return store.readCatalog(sql);
      });

      expect(after.map((entry) => entry.name)).toStrictEqual(before.map((entry) => entry.name));
      expect(after[0]?.definition).not.toBe(before[0]?.definition);
    },
  },

  {
    name: `it leaves no deleted value in the database or its log after scrub`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();
      const marker = 'erase-me-7f3a9c41d2b84e60';

      store.transaction((sql) => {
        sql.run('CREATE TABLE demo_keys (id TEXT PRIMARY KEY, wrapped BLOB NOT NULL)');

        sql.run(
          'INSERT INTO demo_keys (id, wrapped) VALUES (?, ?)',
          'key-1',
          new TextEncoder().encode(marker),
        );
      });

      store.transaction((sql) => sql.run('DELETE FROM demo_keys WHERE id = ?', 'key-1'));
      store.scrub();

      const files = [ctx.path, `${ctx.path}-wal`].filter((file) => existsSync(file));

      expect(files.filter((file) => readFileSync(file).includes(marker))).toStrictEqual([]);
    },
  },

  {
    name: `it refuses scrub inside a transaction`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      const run = () => {
        store.transaction(() => {
          store.scrub();
        });
      };

      expect(run).toThrow();
    },
  },

  {
    name: `it refuses scrub after close`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.close();

      const run = () => {
        store.scrub();
      };

      expect(run).toThrow();
    },
  },

  {
    name: `it closes twice without error and refuses a transaction after close`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.close();
      store.close();

      const run = () => store.transaction(() => 1);

      expect(run).toThrow();
    },
  },
  ...[
    'INSERT INTO storage_probe (id) VALUES (1)',
    'UPDATE storage_probe SET id = 2',
    'DELETE FROM storage_probe',
    'DROP TABLE storage_probe',
    'ALTER TABLE storage_probe ADD COLUMN extra TEXT',
    'CREATE TRIGGER demo_sneak AFTER INSERT ON demo_items BEGIN DELETE FROM storage_probe; END',
  ].map((statement): StoreCase => ({
    name: `it refuses the storage-reserved write ${statement}`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => {
        sql.run('CREATE TABLE demo_items (id INTEGER)');
        store.writeLedger(sql, 'CREATE TABLE storage_probe (id INTEGER)');
        store.writeLedger(sql, 'INSERT INTO storage_probe (id) VALUES (1)');
      });

      const run = () => store.transaction((sql) => sql.run(statement));

      expect(run).toThrow();
    },
  })),
  {
    name: `it lets an ordinary read see a storage-reserved table`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => {
        store.writeLedger(sql, 'CREATE TABLE storage_probe (id INTEGER)');
        store.writeLedger(sql, 'INSERT INTO storage_probe (id) VALUES (?)', 7);
      });

      const rows = store.transaction((sql) => sql.all('SELECT id FROM storage_probe'));

      expect(rows).toStrictEqual([{ id: 7 }]);
    },
  },
  {
    name: `it rolls back a ledger write with the transaction that made it`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => store.writeLedger(sql, 'CREATE TABLE storage_probe (id INTEGER)'));

      const run = () =>
        store.transaction((sql) => {
          store.writeLedger(sql, 'INSERT INTO storage_probe (id) VALUES (?)', 1);
          throw new Error('stop here');
        });

      expect(run).toThrow('stop here');
      expect(store.transaction((sql) => sql.all('SELECT id FROM storage_probe'))).toStrictEqual([]);
    },
  },
  ...[
    'CREATE TEMP TABLE demo_scratch (id TEXT)',
    'CREATE TEMPORARY TABLE demo_scratch (id TEXT)',
    'CREATE TEMP VIEW demo_view AS SELECT 1',
    'CREATE TEMP TRIGGER demo_spy AFTER INSERT ON demo_items BEGIN SELECT 1; END',
    'CREATE TABLE temp.demo_scratch (id TEXT)',
  ].map((statement): StoreCase => ({
    name: `it refuses the temporary schema statement ${statement}`,
    run: (openStore) => {
      const ctx = setupTest(openStore);
      const store = ctx.open();

      store.transaction((sql) => sql.run('CREATE TABLE demo_items (id TEXT)'));

      const run = () => store.transaction((sql) => sql.run(statement));

      expect(run).toThrow();
    },
  })),
];

function setupTest(openStore: OpenTestStore) {
  const path = createStorePath();

  const open = (): Store => {
    const store = openStore(path);

    onTestFinished(() => {
      store.close();
    });

    return store;
  };

  return { path, open };
}
