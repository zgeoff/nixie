import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { PLACE_MIGRATIONS } from '../schema/place-migrations.ts';
import type { PlacesTables } from '../types.ts';
import { placesProjection } from './places-projection.ts';

type Fields = Readonly<Record<string, string | true | null>>;

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<PlacesTables>('places', PLACE_MIGRATIONS),
    projection: placesProjection,
    readRows: (db) =>
      db
        .selectFrom('places_places')
        .select(['level', 'level_seq', 'added_event_id', 'name_event_id'])
        .execute(),
  });

  const subject = { type: 'places.place', id: 'plc-1' };

  return {
    ...store,
    subject,
    add: () =>
      store.append(
        {
          kind: 'places.added',
          subject,
          clear: { kind: 'site', level: 'known', key: 'digest-1', addedBy: 'you' },
          payload: { place: 'shop.example', name: null },
        },
        1000,
      ),
    change: (clear: Fields, payload: Fields) =>
      store.append({ kind: 'places.changed', subject, clear, payload }, 2000),
    remove: () => store.append({ kind: 'places.removed', subject }, 3000),
  };
}

test('it keeps the newest level and name of a place', async () => {
  const ctx = await setupTest();
  const added = await ctx.add();
  const blocked = await ctx.change({ level: 'blocked' }, {});
  const named = await ctx.change({ isRenamed: true }, { name: 'The shop' });
  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    level: 'blocked' as const,
    level_seq: blocked.seq,
    added_event_id: added.eventID,
    name_event_id: named.eventID,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it drops a place once it is removed', async () => {
  const ctx = await setupTest();

  await ctx.add();
  await ctx.remove();

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it drops a place once it is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.add();
  await ctx.change({ level: 'blocked' }, {});
  await ctx.erase({ subject: ctx.subject });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [], rebuilt: [] });
});

test('it keeps the level and loses the name when only the event of the change is erased', async () => {
  const ctx = await setupTest();
  const added = await ctx.add();
  const changed = await ctx.change({ level: 'blocked', isRenamed: true }, { name: 'The shop' });

  await ctx.erase({ eventID: changed.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    level: 'blocked' as const,
    level_seq: changed.seq,
    added_event_id: added.eventID,
    name_event_id: null,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
