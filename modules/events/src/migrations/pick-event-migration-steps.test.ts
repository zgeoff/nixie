import { expect, test } from 'bun:test';
import type { EventMigration } from '../types.ts';
import { pickEventMigrationSteps } from './pick-event-migration-steps.ts';

test('it gives the migrations that each owner has not run, in list order', () => {
  const first: EventMigration = { name: 'first', kinds: ['garden.planted'], up: (event) => event };
  const second: EventMigration = { ...first, name: 'second' };
  const third: EventMigration = { ...first, name: 'third', kinds: ['shed.locked'] };

  const plan = pickEventMigrationSteps(
    [
      { owner: 'garden', position: 0, name: 'first' },
      { owner: 'gone', position: 0, name: 'other' },
    ],
    [
      { owner: 'garden', migrations: [first, second] },
      { owner: 'shed', migrations: [third] },
    ],
  );

  expect(plan).toStrictEqual({
    kind: 'plan',
    steps: [
      { owner: 'garden', position: 1, migration: second },
      { owner: 'shed', position: 0, migration: third },
    ],
  });
});

test.each([
  {
    lists: 'the kind of another owner',
    migrations: [{ name: 'first', kinds: ['gardenia.planted'] }],
    ran: [],
    reason: 'invalid',
  },
  {
    lists: 'one name twice',
    migrations: [
      { name: 'first', kinds: [] },
      { name: 'first', kinds: [] },
    ],
    ran: [],
    reason: 'invalid',
  },
  {
    lists: 'one that ran under another name',
    migrations: [{ name: 'renamed', kinds: [] }],
    ran: ['first'],
    reason: 'invalid',
  },
  {
    lists: 'two that ran the other way round',
    migrations: [
      { name: 'second', kinds: [] },
      { name: 'first', kinds: [] },
    ],
    ran: ['first', 'second'],
    reason: 'invalid',
  },
  {
    lists: 'fewer than the store ran',
    migrations: [{ name: 'first', kinds: [] }],
    ran: ['first', 'second'],
    reason: 'newer',
  },
])('it refuses a list that holds $lists', (row) => {
  const plan = pickEventMigrationSteps(
    row.ran.map((name, position) => ({ owner: 'garden', position, name })),
    [
      {
        owner: 'garden',
        migrations: row.migrations.map((migration) => ({ ...migration, up: (event) => event })),
      },
    ],
  );

  expect(plan).toStrictEqual({
    kind: 'refused',
    reason: row.reason,
    detail: expect.stringContaining('garden'),
  });
});
