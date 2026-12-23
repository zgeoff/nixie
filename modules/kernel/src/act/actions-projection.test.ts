import { expect, test } from 'bun:test';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { ACTIONS_PROJECTION } from './actions-projection.ts';

interface SettledClear {
  readonly state: string;
  readonly reach?: readonly string[];
  readonly freesKey?: true;
}

async function setupTest() {
  const projection = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: ACTIONS_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('kernel_actions')
        .select(['action_id', 'once_key', 'routine', 'holds_result'])
        .select((eb) => eb('reach_event_id', 'is not', null).as('has_reach'))
        .orderBy('action_id')
        .execute(),
  });

  return {
    ...projection,
    start: (id: string) =>
      projection.append(
        {
          kind: 'kernel.action-started',
          subject: { type: 'kernel.action', id },
          clear: {
            operation: 'garden.unlock',
            actorID: 'owner',
            cause: [],
            inputDigest: 'digest-1',
            askedAtMs: 1000,
            once: 'press-1',
          },
        },
        1000,
      ),
    settle: (id: string, clear: SettledClear) =>
      projection.append(
        {
          kind: 'kernel.action-settled',
          subject: { type: 'kernel.action', id },
          clear: { reads: [], ...clear },
        },
        2000,
      ),
  };
}

test('it holds the same keys after a rebuild, and none for an action refused for a tap', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');
  await ctx.settle('action-1', { state: 'denied', freesKey: true });
  await ctx.start('action-2');
  await ctx.settle('action-2', { state: 'done' });

  const rows = [
    { action_id: 'action-1', once_key: null, routine: 1, holds_result: 1, has_reach: 0 },
    { action_id: 'action-2', once_key: 'press-1', routine: 0, holds_result: 1, has_reach: 0 },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({
    live: [...rows],
    rebuilt: [...rows],
  });
});

test('it keeps the key of a deny that no better evidence lifts', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');
  await ctx.settle('action-1', { state: 'denied' });

  const rows = [
    { action_id: 'action-1', once_key: 'press-1', routine: 0, holds_result: 1, has_reach: 0 },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({
    live: [...rows],
    rebuilt: [...rows],
  });
});

test('it holds the same reach after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.start('action-1');

  await ctx.settle('action-1', {
    state: 'asked',
    reach: ['garden.unlock'],
  });

  const rows = [
    { action_id: 'action-1', once_key: 'press-1', routine: 0, holds_result: 1, has_reach: 1 },
  ] as const;

  const read = await ctx.readLiveAndRebuilt();

  expect(read).toStrictEqual({ live: [...rows], rebuilt: [...rows] });
});
