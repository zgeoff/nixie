import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { computerProjection } from '../state/computer-projection.ts';
import type { ComputerTables } from '../types.ts';
import { COMPUTER_EVENT_MIGRATIONS } from './computer-event-migrations.ts';
import { COMPUTER_MIGRATIONS } from './computer-migrations.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<ComputerTables>('computer', COMPUTER_MIGRATIONS),
    projection: computerProjection,
    readRows: (db) => db.selectFrom('computer_views').select(['view_id', 'action_id']).execute(),
  });
}

test('it gives an old view no action, and the view still builds its row', async () => {
  const ctx = await setupTest();

  const oldView = z.object({
    clear: z.record(z.string(), z.json()),
    payload: z.record(z.string(), z.json()),
  });

  const old = oldView.parse(
    JSON.parse(
      '{"clear":{"kind":"screen","guest":"guest","tab":null,"page":null,"text":null,"picture":null},"payload":{"kind":"screen","front":{"kind":"terminal"}}}',
    ),
  );

  const [migration] = COMPUTER_EVENT_MIGRATIONS;

  invariant(migration, 'the migration is listed');

  const migrated = migration.up(old);

  await ctx.append(
    {
      kind: 'computer.viewed',
      subject: { type: 'computer.view', id: 'old' },
      clear: { ...migrated.clear },
    },
    1000,
  );

  const read = await ctx.readLiveAndRebuilt();

  expect(migrated).toStrictEqual({
    clear: {
      action: null,
      kind: 'screen',
      guest: 'guest',
      tab: null,
      page: null,
      text: null,
      picture: null,
    },
    payload: { kind: 'screen', front: { kind: 'terminal' } },
  });

  expect(read.live).toStrictEqual([{ view_id: 'old', action_id: null }]);
});

test('it keeps the action of a view that says one', () => {
  const [migration] = COMPUTER_EVENT_MIGRATIONS;

  invariant(migration, 'the migration is listed');

  expect(migration.up({ clear: { action: 'look' }, payload: null })).toStrictEqual({
    clear: { action: 'look' },
    payload: null,
  });
});
