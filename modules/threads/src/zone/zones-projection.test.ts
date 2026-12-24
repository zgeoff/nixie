import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import type { ThreadsTables } from '../types.ts';
import { ZONES_PROJECTION } from './zones-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ThreadsTables>('threads', THREADS_MIGRATIONS),
    projection: ZONES_PROJECTION,
    readRows: (db) => db.selectFrom('threads_zones').select('zone').orderBy('seq').execute(),
  });

  return {
    ...projection,
    deliver: (messageID: string, kind: 'user' | 'actor', zone?: string) =>
      projection.append(
        {
          kind: 'threads.delivered',
          subject: { type: 'threads.message', id: messageID },
          clear: {
            threadID: 'home',
            type: 'threads.text',
            sender: 'post',
            keyDigest: messageID,
            from: { kind, id: kind, actionID: null },
            wakes: false,
            wakesAtMs: 0,
            wakesInRow: 0,
            actionID: null,
            isHeld: false,
            isForUser: false,
          },
          payload: {
            type: 'threads.text',
            value: { text: 'Prune the figs', ...(zone === undefined ? {} : { zone }) },
          },
        },
        1_800_000_000_000,
      ),
  };
}

test("it keeps the zone of each message of the user's that carries one, live and after a rebuild", async () => {
  const ctx = await setupTest();

  await ctx.deliver('message-1', 'user', 'Asia/Tokyo');
  await ctx.deliver('message-2', 'user');
  await ctx.deliver('message-3', 'actor', 'Europe/Lisbon');

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [{ zone: 'Asia/Tokyo' }], rebuilt: [{ zone: 'Asia/Tokyo' }] });
});

test('it drops the zone of a message that was erased, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.deliver('message-1', 'user', 'Asia/Tokyo');

  const newest = await ctx.deliver('message-2', 'user', 'Europe/Lisbon');

  await ctx.erase({ eventID: newest.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: [{ zone: 'Asia/Tokyo' }], rebuilt: [{ zone: 'Asia/Tokyo' }] });
});
