import { expect, test } from 'bun:test';
import { pickMigrationSteps } from './pick-migration-steps.ts';

test('it plans every migration of a new owner from position 0', () => {
  const migration = { name: 'create-items', up: () => Promise.resolve() };

  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          { migration, checksum: 'sum-1', statements: ['create table "alpha_items" ("id" text)'] },
        ],
      },
    ],
    [],
  );

  expect(plan).toStrictEqual({
    kind: 'plan',
    steps: [{ owner: 'alpha', position: 0, checksum: 'sum-1', migration }],
    dormant: [],
  });
});

test('it plans only the migrations after the recorded ones', () => {
  const first = { name: 'create-items', up: () => Promise.resolve() };
  const second = { name: 'add-label', up: () => Promise.resolve() };

  const plan = pickMigrationSteps(
    [{ owner: 'alpha', position: 0, name: 'create-items', checksum: 'sum-1' }],
    [
      {
        owner: 'alpha',
        revisions: [
          { migration: first, checksum: 'sum-1', statements: [] },
          { migration: second, checksum: 'sum-2', statements: [] },
        ],
      },
    ],
    ['alpha_items'],
  );

  expect(plan).toStrictEqual({
    kind: 'plan',
    steps: [{ owner: 'alpha', position: 1, checksum: 'sum-2', migration: second }],
    dormant: [],
  });
});

test('it reads ledger rows in position order whatever order they arrive in', () => {
  const plan = pickMigrationSteps(
    [
      { owner: 'alpha', position: 1, name: 'two', checksum: 'sum-2' },
      { owner: 'alpha', position: 0, name: 'one', checksum: 'sum-1' },
    ],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'one', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
          {
            migration: { name: 'two', up: () => Promise.resolve() },
            checksum: 'sum-2',
            statements: [],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toStrictEqual({ kind: 'plan', steps: [], dormant: [] });
});

test('it plans nothing when the recorded owners are declared in another order', () => {
  const plan = pickMigrationSteps(
    [
      { owner: 'alpha', position: 0, name: 'create-items', checksum: 'sum-a' },
      { owner: 'beta', position: 0, name: 'create-rows', checksum: 'sum-b' },
    ],
    [
      {
        owner: 'beta',
        revisions: [
          {
            migration: { name: 'create-rows', up: () => Promise.resolve() },
            checksum: 'sum-b',
            statements: [],
          },
        ],
      },
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'create-items', up: () => Promise.resolve() },
            checksum: 'sum-a',
            statements: [],
          },
        ],
      },
    ],
    ['alpha_items', 'beta_rows'],
  );

  expect(plan).toStrictEqual({ kind: 'plan', steps: [], dormant: [] });
});

test('it reports ledger owners that no owner declares as dormant, sorted', () => {
  const plan = pickMigrationSteps(
    [
      { owner: 'zeta', position: 0, name: 'a', checksum: 'x' },
      { owner: 'beta', position: 0, name: 'a', checksum: 'x' },
      { owner: 'beta', position: 1, name: 'b', checksum: 'y' },
    ],
    [{ owner: 'alpha', revisions: [] }],
    [],
  );

  expect(plan).toStrictEqual({ kind: 'plan', steps: [], dormant: ['beta', 'zeta'] });
});

test.each([
  ['Alpha', 'malformed-owner'],
  ['alpha_items', 'malformed-owner'],
  ['9lives', 'malformed-owner'],
  ['', 'malformed-owner'],
  ['storage', 'reserved-owner'],
  ['sqlite', 'reserved-owner'],
])('it refuses the owner name %p as %s', (owner, reason) => {
  const plan = pickMigrationSteps([], [{ owner, revisions: [] }], []);

  expect(plan).toMatchObject({ kind: 'refused', reason, owner });
});

test('it refuses two owners with one name', () => {
  const plan = pickMigrationSteps(
    [],
    [
      { owner: 'alpha', revisions: [] },
      { owner: 'alpha', revisions: [] },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'duplicate-owner', owner: 'alpha' });
});

test('it refuses a migration name used twice by one owner', () => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'create-items', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
          {
            migration: { name: 'create-items', up: () => Promise.resolve() },
            checksum: 'sum-2',
            statements: [],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'duplicate-revision', owner: 'alpha' });
});

test.each([
  ['changed SQL', 'create-items', 'sum-edited'],
  ['a renamed migration', 'make-items', 'sum-1'],
])('it refuses %s at a recorded position', (_case, name, checksum) => {
  const plan = pickMigrationSteps(
    [{ owner: 'alpha', position: 0, name: 'create-items', checksum: 'sum-1' }],
    [
      {
        owner: 'alpha',
        revisions: [{ migration: { name, up: () => Promise.resolve() }, checksum, statements: [] }],
      },
    ],
    ['alpha_items'],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a migration removed from the middle of an applied list', () => {
  const plan = pickMigrationSteps(
    [
      { owner: 'alpha', position: 0, name: 'one', checksum: 'sum-1' },
      { owner: 'alpha', position: 1, name: 'two', checksum: 'sum-2' },
    ],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'one', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
          {
            migration: { name: 'three', up: () => Promise.resolve() },
            checksum: 'sum-3',
            statements: [],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a ledger with a gap in its positions', () => {
  const plan = pickMigrationSteps(
    [{ owner: 'alpha', position: 1, name: 'two', checksum: 'sum-2' }],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'one', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
          {
            migration: { name: 'two', up: () => Promise.resolve() },
            checksum: 'sum-2',
            statements: [],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a ledger that holds more migrations than the owner declares', () => {
  const plan = pickMigrationSteps(
    [
      { owner: 'alpha', position: 0, name: 'one', checksum: 'sum-1' },
      { owner: 'alpha', position: 1, name: 'two', checksum: 'from-a-newer-build' },
    ],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'one', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'database-ahead', owner: 'alpha' });
});

test('it refuses an owner whose objects exist while the ledger records none of its migrations', () => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'create-items', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [],
          },
        ],
      },
    ],
    ['alpha_items', 'beta_notes'],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'untracked-schema', owner: 'alpha' });
});

test('it plans a new owner when only other owners have objects', () => {
  const migration = { name: 'create-items', up: () => Promise.resolve() };

  const plan = pickMigrationSteps(
    [],
    [{ owner: 'alpha', revisions: [{ migration, checksum: 'sum-1', statements: [] }] }],
    ['alphabet_items', 'beta_notes'],
  );

  expect(plan).toMatchObject({ kind: 'plan', steps: [{ owner: 'alpha', migration }] });
});

test.each([
  ['commit', "transaction control goes through the store's transactions and savepoints"],
  ['create temp table "alpha_scratch" ("id" text)', 'a call cannot create a temporary object'],
  ['delete from "storage_revisions"', 'only the migration runner writes the storage_ tables'],
])('it refuses a pending migration that compiles to %p', (statement, refusal) => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'sneaky', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [statement],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toStrictEqual({
    kind: 'refused',
    reason: 'revision-failed',
    owner: 'alpha',
    detail: `sneaky statement 0: ${refusal}`,
  });
});

test.each([
  'drop table "beta_notes"',
  'drop table if exists "beta_notes"',
  'drop index "beta_notes_id"',
  'DROP TRIGGER beta_guard',
  'drop table main.beta_notes',
  'drop table if exists "main"."beta_notes"',
  'drop table temp.alpha_items',
])('it refuses a pending migration that drops another owner object with %p', (statement) => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'reset', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: [statement],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'foreign-schema-change', owner: 'alpha' });
});

test.each(['drop table if exists "alpha_items"', 'drop table main.alpha_items'])(
  'it plans a migration that drops its own table with %p',
  (statement) => {
    const migration = { name: 'drop-items', up: () => Promise.resolve() };

    const plan = pickMigrationSteps(
      [],
      [
        {
          owner: 'alpha',
          revisions: [{ migration, checksum: 'sum-1', statements: [statement] }],
        },
      ],
      [],
    );

    expect(plan).toMatchObject({ kind: 'plan', steps: [{ owner: 'alpha', migration }] });
  },
);

test('it leaves an applied migration unchecked when its SQL would now be refused', () => {
  const plan = pickMigrationSteps(
    [{ owner: 'alpha', position: 0, name: 'old', checksum: 'sum-1' }],
    [
      {
        owner: 'alpha',
        revisions: [
          {
            migration: { name: 'old', up: () => Promise.resolve() },
            checksum: 'sum-1',
            statements: ['drop table "beta_notes"'],
          },
        ],
      },
    ],
    [],
  );

  expect(plan).toStrictEqual({ kind: 'plan', steps: [], dormant: [] });
});
