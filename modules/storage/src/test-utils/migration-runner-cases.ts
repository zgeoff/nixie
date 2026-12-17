import { expect, onTestFinished } from 'bun:test';
import { migrate } from '../migrate.ts';
import type { Schema, Store } from '../types.ts';
import { createStorePath } from './create-store-path.ts';
import type { OpenTestStore, StoreCase } from './types.ts';

// The migration runner's guarantees, run against a real Store so rollback is proven on the engine
// that ships. Run each one from the adapter's own test file with test.each.
export const migrationRunnerCases: readonly StoreCase[] = [
  {
    name: `it applies every schema's revisions in order and reports them`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'create-items',
              statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
            },
            { name: 'add-label', statements: ['ALTER TABLE alpha_items ADD COLUMN label TEXT'] },
          ],
        },
        {
          owner: 'beta',
          revisions: [
            { name: 'create-notes', statements: ['CREATE TABLE beta_notes (id TEXT PRIMARY KEY)'] },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'migrated',
        applied: [
          { owner: 'alpha', name: 'create-items' },
          { owner: 'alpha', name: 'add-label' },
          { owner: 'beta', name: 'create-notes' },
        ],
        dormant: [],
      });

      expect(ctx.readRows('SELECT label FROM alpha_items')).toStrictEqual([]);
    },
  },

  {
    name: `it applies nothing when every declared revision is already recorded`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const schemas = [
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'create-items',
              statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
            },
          ],
        },
      ];

      ctx.migrate(schemas);

      const result = ctx.migrate(schemas);

      expect(result).toStrictEqual({ kind: 'migrated', applied: [], dormant: [] });
    },
  },

  {
    name: `it applies only a revision added after the last run`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const first = {
        name: 'create-items',
        statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
      };

      ctx.migrate([{ owner: 'alpha', revisions: [first] }]);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            first,
            { name: 'add-label', statements: ['ALTER TABLE alpha_items ADD COLUMN label TEXT'] },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'migrated',
        applied: [{ owner: 'alpha', name: 'add-label' }],
        dormant: [],
      });
    },
  },

  {
    name: `it leaves a fresh database empty when a later owner's revision fails`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'create-items',
              statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
            },
          ],
        },
        {
          owner: 'beta',
          revisions: [
            {
              name: 'broken',
              statements: [
                'CREATE TABLE beta_notes (id TEXT PRIMARY KEY)',
                'INSERT INTO beta_missing VALUES (1)',
              ],
            },
          ],
        },
      ]);

      expect(result).toStrictEqual({
        kind: 'refused',
        reason: 'revision-failed',
        owner: 'beta',
        detail: expect.stringContaining('broken statement 1'),
      });

      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },

  {
    name: `it leaves an existing database and its ledger as they were when a revision fails`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const first = {
        name: 'create-items',
        statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
      };

      ctx.migrate([{ owner: 'alpha', revisions: [first] }]);

      const before = {
        catalog: ctx.readCatalog(),
        ledger: ctx.readRows('SELECT * FROM storage_revisions'),
      };

      ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            first,
            {
              name: 'add-and-fail',
              statements: ['ALTER TABLE alpha_items ADD COLUMN label TEXT', 'NOT SQL'],
            },
          ],
        },
      ]);

      expect({
        catalog: ctx.readCatalog(),
        ledger: ctx.readRows('SELECT * FROM storage_revisions'),
      }).toStrictEqual(before);
    },
  },

  {
    name: `it refuses a revision that tries to commit early, and keeps nothing it wrote`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            { name: 'sneaky', statements: ['CREATE TABLE alpha_items (id TEXT)', 'COMMIT'] },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'revision-failed', owner: 'alpha' });
      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },

  {
    name: `it returns a refusal, and keeps nothing, when a statement ends the transaction itself`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'self-rollback',
              statements: [
                'CREATE TABLE alpha_items (id TEXT PRIMARY KEY)',
                "INSERT INTO alpha_items (id) VALUES ('item-1')",
                "INSERT OR ROLLBACK INTO alpha_items (id) VALUES ('item-1')",
              ],
            },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'revision-failed', owner: 'alpha' });
      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },

  {
    name: `it refuses a statement that holds two statements`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'two-in-one',
              statements: ['CREATE TABLE alpha_a (id TEXT); CREATE TABLE alpha_b (id TEXT)'],
            },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'revision-failed', owner: 'alpha' });
      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },

  ...[
    { reach: 'creates a table outside its prefix', statement: 'CREATE TABLE items (id TEXT)' },
    {
      reach: 'creates a table in another owner prefix',
      statement: 'CREATE TABLE beta_items (id TEXT)',
    },
    {
      reach: 'alters another owner table',
      statement: 'ALTER TABLE beta_notes ADD COLUMN stolen TEXT',
    },
    { reach: 'drops another owner table', statement: 'DROP TABLE beta_notes' },
    {
      reach: 'indexes another owner table under its own prefix',
      statement: 'CREATE INDEX alpha_peek ON beta_notes (id)',
    },
    {
      reach: 'adds a trigger to another owner table',
      statement: 'CREATE TRIGGER alpha_spy AFTER INSERT ON beta_notes BEGIN SELECT 1; END',
    },
  ].map((row): StoreCase => ({
    name: `it refuses a revision that ${row.reach}, and keeps nothing it wrote`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const notes = {
        owner: 'beta',
        revisions: [
          { name: 'create-notes', statements: ['CREATE TABLE beta_notes (id TEXT PRIMARY KEY)'] },
        ],
      };

      ctx.migrate([notes]);

      const before = ctx.readCatalog();

      const result = ctx.migrate([
        notes,
        { owner: 'alpha', revisions: [{ name: 'reach-out', statements: [row.statement] }] },
      ]);

      expect(result).toMatchObject({
        kind: 'refused',
        reason: 'foreign-schema-change',
        owner: 'alpha',
      });

      expect(ctx.readCatalog()).toStrictEqual(before);
    },
  })),

  {
    name: `it refuses an applied revision whose statements changed`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'create-items',
              statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
            },
          ],
        },
      ]);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'create-items',
              statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY, label TEXT)'],
            },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
    },
  },

  {
    name: `it refuses a database that recorded more revisions than the build declares`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const first = {
        name: 'create-items',
        statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
      };

      ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            first,
            { name: 'add-label', statements: ['ALTER TABLE alpha_items ADD COLUMN label TEXT'] },
          ],
        },
      ]);

      const result = ctx.migrate([{ owner: 'alpha', revisions: [first] }]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'database-ahead', owner: 'alpha' });
    },
  },

  {
    name: `it reports an owner the build leaves out as dormant and keeps its data`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const alpha = {
        owner: 'alpha',
        revisions: [
          { name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'] },
        ],
      };

      ctx.migrate([
        alpha,
        {
          owner: 'beta',
          revisions: [
            {
              name: 'create-notes',
              statements: [
                'CREATE TABLE beta_notes (id TEXT PRIMARY KEY)',
                "INSERT INTO beta_notes (id) VALUES ('note-1')",
              ],
            },
          ],
        },
      ]);

      const result = ctx.migrate([alpha]);

      expect(result).toStrictEqual({ kind: 'migrated', applied: [], dormant: ['beta'] });
      expect(ctx.readRows('SELECT id FROM beta_notes')).toStrictEqual([{ id: 'note-1' }]);
    },
  },

  {
    name: `it records each applied revision with the time it was given`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      ctx.migrate(
        [
          {
            owner: 'alpha',
            revisions: [
              {
                name: 'create-items',
                statements: ['CREATE TABLE alpha_items (id TEXT PRIMARY KEY)'],
              },
            ],
          },
        ],
        1_765_000_000_000,
      );

      expect(
        ctx.readRows('SELECT owner, position, name, applied_at_ms FROM storage_revisions'),
      ).toStrictEqual([
        { owner: 'alpha', position: 0, name: 'create-items', applied_at_ms: 1_765_000_000_000 },
      ]);
    },
  },
  {
    name: `it refuses a revision that drops and recreates another owner's table, and keeps that owner's rows`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const notes = {
        owner: 'beta',
        revisions: [
          {
            name: 'create-notes',
            statements: [
              'CREATE TABLE beta_notes (id TEXT PRIMARY KEY)',
              "INSERT INTO beta_notes (id) VALUES ('note-1')",
            ],
          },
        ],
      };

      ctx.migrate([notes]);

      const result = ctx.migrate([
        notes,
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'reset-notes',
              statements: [
                'DROP TABLE beta_notes',
                'CREATE TABLE beta_notes (id TEXT PRIMARY KEY)',
              ],
            },
          ],
        },
      ]);

      expect(result).toMatchObject({
        kind: 'refused',
        reason: 'foreign-schema-change',
        owner: 'alpha',
      });

      expect(ctx.readRows('SELECT id FROM beta_notes')).toStrictEqual([{ id: 'note-1' }]);
    },
  },
  {
    name: `it refuses a revision that creates a temporary table, and records nothing`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            { name: 'scratch', statements: ['CREATE TEMP TABLE alpha_scratch (id TEXT)'] },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'revision-failed', owner: 'alpha' });
      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },
  {
    name: `it returns a refusal, and keeps nothing, when a deferred foreign key fails at commit`,
    run: (openStore) => {
      const ctx = setupTest(openStore);

      const result = ctx.migrate([
        {
          owner: 'alpha',
          revisions: [
            {
              name: 'orphan',
              statements: [
                'CREATE TABLE alpha_lists (id INTEGER PRIMARY KEY)',
                'CREATE TABLE alpha_entries (list_id INTEGER REFERENCES alpha_lists (id) DEFERRABLE INITIALLY DEFERRED)',
                'INSERT INTO alpha_entries (list_id) VALUES (1)',
              ],
            },
          ],
        },
      ]);

      expect(result).toMatchObject({ kind: 'refused', reason: 'commit-failed', owner: 'alpha' });
      expect(ctx.readCatalog()).toStrictEqual([]);
    },
  },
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

  const store = open();

  return {
    store,
    migrate: (schemas: readonly Schema[], atMs = 1000) => migrate(store, schemas, atMs),
    readCatalog: () =>
      store
        .transaction((sql) => store.readCatalog(sql))
        .map((entry) => `${entry.type} ${entry.name}: ${entry.definition}`)
        .toSorted(),
    readRows: (text: string) => store.transaction((sql) => sql.all(text)),
  };
}
