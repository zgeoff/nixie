import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { COMPUTER_MIGRATIONS } from '../schema/computer-migrations.ts';
import type { ComputerTables } from '../types.ts';
import { computerProjection } from './computer-projection.ts';
import { readUseThread } from './read-use-thread.ts';

// The desktop's rows, with an action named for the thread it came from, and one that no thread made.
async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<ComputerTables>('computer', COMPUTER_MIGRATIONS),
    projection: computerProjection,
    readRows: async (db) => {
      const thread = await readUseThread(db, (actionID) => {
        const [named = null] = actionID.startsWith('stray') ? [] : actionID.split('/');

        return Promise.resolve(named);
      });

      return [thread];
    },
  });

  return {
    addOpening: (action: string) =>
      store.append(
        {
          kind: 'computer.opened',
          subject: { type: 'computer.desktop', id: 'desk' },
          clear: { action },
        },
        1000,
      ),
    addView: (id: string, action: string | null) =>
      store.append(
        {
          kind: 'computer.viewed',
          subject: { type: 'computer.view', id },
          clear: {
            action,
            kind: 'screen',
            guest: 'guest',
            tab: null,
            page: null,
            text: null,
            picture: null,
          },
        },
        2000,
      ),
    readThread: async () => {
      const read = await store.readLiveAndRebuilt();

      return read.live[0];
    },
  };
}

test('it names nobody past a view that says no action, whoever opened the desktop before it', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('orchard/1');
  await ctx.addView('old', null);

  const thread = await ctx.readThread();

  expect(thread).toBeNull();
});

test('it names the thread of a use that is newer than every view with no action', async () => {
  const ctx = await setupTest();

  await ctx.addView('old', null);
  await ctx.addOpening('orchard/1');

  const thread = await ctx.readThread();

  expect(thread).toBe('orchard');
});

test('it names a thread behind any number of newer uses that no thread made', async () => {
  const ctx = await setupTest();

  await ctx.addOpening('orchard/1');

  for (let use = 0; use < 101; use += 1) {
    await ctx.addOpening(`stray-${use}`);
  }

  const thread = await ctx.readThread();

  expect(thread).toBe('orchard');
});
