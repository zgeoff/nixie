import { expect, test } from 'bun:test';
import { buildRevisionChecksum } from './build-revision-checksum.ts';
import { pickMigrationSteps } from './pick-migration-steps.ts';

test('it plans every revision of a new owner from position 0', () => {
  const statements = ['CREATE TABLE alpha_items (id TEXT)'];

  const plan = pickMigrationSteps(
    [],
    [{ owner: 'alpha', revisions: [{ name: 'create-items', statements }] }],
    [],
  );

  expect(plan).toStrictEqual({
    kind: 'plan',
    steps: [
      {
        owner: 'alpha',
        position: 0,
        name: 'create-items',
        checksum: expect.any(String),
        statements,
      },
    ],
    dormant: [],
  });
});

test('it plans only the revisions after the recorded ones', () => {
  const first = { name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] };

  const second = {
    name: 'add-label',
    statements: ['ALTER TABLE alpha_items ADD COLUMN label TEXT'],
  };

  const ledger = [
    { owner: 'alpha', position: 0, name: 'create-items', checksum: buildRevisionChecksum(first) },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [first, second] }], []);

  expect(plan).toStrictEqual({
    kind: 'plan',
    steps: [
      {
        owner: 'alpha',
        position: 1,
        name: 'add-label',
        checksum: buildRevisionChecksum(second),
        statements: second.statements,
      },
    ],
    dormant: [],
  });
});

test('it reads ledger rows in position order whatever order they arrive in', () => {
  const first = { name: 'one', statements: ['CREATE TABLE alpha_one (id TEXT)'] };
  const second = { name: 'two', statements: ['CREATE TABLE alpha_two (id TEXT)'] };

  const ledger = [
    { owner: 'alpha', position: 1, name: 'two', checksum: buildRevisionChecksum(second) },
    { owner: 'alpha', position: 0, name: 'one', checksum: buildRevisionChecksum(first) },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [first, second] }], []);

  expect(plan).toStrictEqual({ kind: 'plan', steps: [], dormant: [] });
});

test('it reports ledger owners that no schema declares as dormant, sorted', () => {
  const ledger = [
    { owner: 'zeta', position: 0, name: 'a', checksum: 'x' },
    { owner: 'beta', position: 0, name: 'a', checksum: 'x' },
    { owner: 'beta', position: 1, name: 'b', checksum: 'y' },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [] }], []);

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

test('it refuses two schemas with one owner', () => {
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

test('it refuses a revision name used twice by one owner', () => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [
          { name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] },
          { name: 'create-items', statements: ['CREATE TABLE alpha_more (id TEXT)'] },
        ],
      },
    ],
    [],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'duplicate-revision', owner: 'alpha' });
});

test.each([
  [
    'a changed statement',
    { name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT, label TEXT)'] },
  ],
  [
    'a renamed revision',
    { name: 'make-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] },
  ],
])('it refuses %s at a recorded position', (_case, declared) => {
  const recorded = { name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] };

  const ledger = [
    {
      owner: 'alpha',
      position: 0,
      name: 'create-items',
      checksum: buildRevisionChecksum(recorded),
    },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [declared] }], []);

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a revision removed from the middle of an applied list', () => {
  const one = { name: 'one', statements: ['CREATE TABLE alpha_one (id TEXT)'] };
  const two = { name: 'two', statements: ['CREATE TABLE alpha_two (id TEXT)'] };
  const three = { name: 'three', statements: ['CREATE TABLE alpha_three (id TEXT)'] };

  const ledger = [
    { owner: 'alpha', position: 0, name: 'one', checksum: buildRevisionChecksum(one) },
    { owner: 'alpha', position: 1, name: 'two', checksum: buildRevisionChecksum(two) },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [one, three] }], []);

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a ledger with a gap in its positions', () => {
  const one = { name: 'one', statements: ['CREATE TABLE alpha_one (id TEXT)'] };
  const two = { name: 'two', statements: ['CREATE TABLE alpha_two (id TEXT)'] };

  const ledger = [
    { owner: 'alpha', position: 1, name: 'two', checksum: buildRevisionChecksum(two) },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [one, two] }], []);

  expect(plan).toMatchObject({ kind: 'refused', reason: 'edited-revision', owner: 'alpha' });
});

test('it refuses a ledger that holds more revisions than the schema declares', () => {
  const one = { name: 'one', statements: ['CREATE TABLE alpha_one (id TEXT)'] };

  const ledger = [
    { owner: 'alpha', position: 0, name: 'one', checksum: buildRevisionChecksum(one) },
    { owner: 'alpha', position: 1, name: 'two', checksum: 'from-a-newer-build' },
  ];

  const plan = pickMigrationSteps(ledger, [{ owner: 'alpha', revisions: [one] }], []);

  expect(plan).toMatchObject({ kind: 'refused', reason: 'database-ahead', owner: 'alpha' });
});

test('it refuses an owner whose objects exist while the ledger records none of its revisions', () => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [{ name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] }],
      },
    ],
    ['alpha_items', 'beta_notes'],
  );

  expect(plan).toMatchObject({ kind: 'refused', reason: 'untracked-schema', owner: 'alpha' });
});

test('it plans a new owner when only other owners have objects', () => {
  const plan = pickMigrationSteps(
    [],
    [
      {
        owner: 'alpha',
        revisions: [{ name: 'create-items', statements: ['CREATE TABLE alpha_items (id TEXT)'] }],
      },
    ],
    ['alphabet_items', 'beta_notes'],
  );

  expect(plan).toMatchObject({ kind: 'plan', steps: [{ owner: 'alpha', name: 'create-items' }] });
});
