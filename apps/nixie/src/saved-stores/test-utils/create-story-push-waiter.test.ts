import { expect, test } from 'bun:test';
import { z } from 'zod';
import { createStoryPushWaiter } from './create-story-push-waiter.ts';
import type { StoryNixie } from './types.ts';

function setupTest() {
  const actions: { id: string; operation: string; sends: { outcome: string }[] }[] = [];
  const reads: number[] = [];

  const request = z.union([
    z.strictObject({ state: z.literal('open') }),
    z.strictObject({ newestFirst: z.literal(true), limit: z.number().max(200) }),
  ]);

  const act: StoryNixie['act'] = (_operation, input) => {
    const page = request.parse(input);

    const available =
      'state' in page
        ? actions.filter((action) => action.sends.some((send) => send.outcome === 'pending'))
        : actions.toReversed();

    const limit = 'limit' in page ? page.limit : 50;
    const records = available.slice(0, limit);

    reads.push(records.length);

    return Promise.resolve({
      records: structuredClone(records),
      hasMore: available.length > limit,
    });
  };

  const addPush = (outcome: string) => {
    const send = { outcome };
    const action = { id: String(actions.length), operation: 'notifications.push', sends: [send] };

    actions.push(action);

    return action;
  };

  const addChanges = (count: number) => {
    for (let index = 0; index < count; index += 1) {
      actions.push({ id: String(actions.length), operation: 'calls.change', sends: [] });
    }
  };

  return { act, actions, reads, addPush, addChanges };
}

test('it counts a new push that falls outside the newest 50 records', async () => {
  const ctx = setupTest();

  ctx.addPush('done');

  const waitForPushes = await createStoryPushWaiter(ctx);

  ctx.addPush('done');
  ctx.addChanges(50);

  await waitForPushes(1);

  expect(ctx.reads).toStrictEqual([0, 1, 8, 16, 32, 52]);
});

test('it rejects an extra push beyond the first page', async () => {
  const ctx = setupTest();

  const waitForPushes = await createStoryPushWaiter(ctx);

  ctx.addPush('done');
  ctx.addChanges(49);
  ctx.addPush('done');

  await expect(waitForPushes(1)).rejects.toThrow('expected 1 completed pushes, saw 2');
});

test('it excludes an older push that moves ahead of the boundary when it finishes', async () => {
  const ctx = setupTest();
  const old = ctx.addPush('pending');

  ctx.addChanges(1);

  const waitForPushes = await createStoryPushWaiter(ctx);

  ctx.actions.shift();

  old.sends = [{ outcome: 'done' }];

  ctx.actions.push(old);
  ctx.addPush('done');

  await waitForPushes(1);

  expect(ctx.reads).toStrictEqual([1, 1, 3]);
});

test('it waits for a pending push and counts its completed sends only once', async () => {
  const ctx = setupTest();

  const waitForPushes = await createStoryPushWaiter({
    act: async (operation, input) => {
      const page = await ctx.act(operation, input);

      if (ctx.reads.length === 3) {
        const push = ctx.actions.at(-1);

        if (push) {
          push.sends = [{ outcome: 'done' }, { outcome: 'done' }];
        }
      }

      return page;
    },
  });

  ctx.addPush('pending');

  await waitForPushes(1);

  expect(ctx.reads).toStrictEqual([0, 0, 1, 1]);
});

test('it fails when the newest 200 actions cannot establish the boundary', async () => {
  const ctx = setupTest();

  ctx.addChanges(1);

  const waitForPushes = await createStoryPushWaiter(ctx);

  ctx.addChanges(199);
  ctx.addPush('done');

  await expect(waitForPushes(1)).rejects.toThrow('the push boundary is missing');
});

test('it refuses an incomplete list of prior open actions', async () => {
  const ctx = setupTest();

  for (let index = 0; index < 51; index += 1) {
    ctx.addPush('pending');
  }

  await expect(createStoryPushWaiter(ctx)).rejects.toThrow('too many open actions');
});
