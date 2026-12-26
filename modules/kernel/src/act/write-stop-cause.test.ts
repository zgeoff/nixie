import { expect, test } from 'bun:test';
import { seedDamagedClear } from '@heynixie/events/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const prepares: string[] = [];
  const held = Promise.withResolvers<undefined>();

  const kit = defineFeature<object>()({
    name: 'chores',
    subjects: { task: { shortIDPrefix: 'tsk', forget: 'plain' } },
    migrations: [],
  });

  const stop = kit.operation({
    description: 'Stops a chore task.',
    input: z.object({ taskID: z.string() }),
    output: z.object({ withdrawn: z.int(), abandoned: z.int(), revoked: z.int() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stop a task.', fields: [] }),
    apply: async (tx, input) => {
      const stopped = await tx.stopCause({ type: 'chores.task', id: input.taskID });

      return done({
        withdrawn: stopped.withdrawnQuestions,
        abandoned: stopped.abandonedSends,
        revoked: stopped.revokedCapabilities,
      });
    },
  });

  const prepareHeld = async (place: string): Promise<null> => {
    prepares.push(place);

    if (place === 'held') {
      await held.promise;
    }

    return null;
  };

  const water = kit.operation({
    description: 'Waters the plants.',
    input: z.object({ bed: z.string() }),
    output: z.object({ bed: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Water ${input.bed}.`, fields: [] }),
    prepare: (input) => prepareHeld(input.bed),
    apply: (_tx, input) => Promise.resolve(done({ bed: input.bed })),
  });

  const mow = kit.operation({
    description: 'Mows the lawn.',
    input: z.object({ lawn: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Mow the lawn.', fields: [] }),
    prepare: (input) => prepareHeld(input.lawn),
    apply: () => Promise.resolve(done(null)),
  });

  // The shop is busy at each attempt, so the order waits for its next one.
  const order = kit.operation({
    description: 'Orders mulch.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'service', id: 'mulch-shop' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Order mulch.', fields: [] }),
    apply: (tx) => tx.send({}),
    send: {
      intent: z.object({}),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () =>
        Promise.reject(
          new SendRefusedError('the shop is busy', { changed: 'nothing', canClear: true }),
        ),
      record: () => Promise.resolve(),
    },
  });

  const chores = kit.feature({
    operations: {
      'chores.stop': stop,
      'chores.water': water,
      'chores.mow': mow,
      'chores.order': order,
    },
  });

  // Once unset, the log keeps each settled action without its result.
  const stored = { hasResults: true };

  const testHost = await startTestHost({
    features: [chores],
    scrubPayload: (event) =>
      event.kind === 'kernel.action-settled' && !stored.hasResults ? {} : event.payload,
    policy: (_wired, input) => {
      if (input.operation === 'chores.mow' && input.check.kind === 'new') {
        return Promise.resolve({ kind: 'ask', reason: { text: 'ask before mowing', credits: [] } });
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  const owner = testHost.capability();

  return {
    ...testHost,
    prepares,
    stored,
    release: () => {
      held.resolve(undefined);
    },
    inTask: (taskID: string) =>
      testHost.capability(undefined, { cause: [{ type: 'chores.task', id: taskID }] }),
    stopTask: (taskID: string) => owner.act('chores.stop', { taskID }),
    stopInWrite: (taskID: string) =>
      testHost.write(chores, (tx) => tx.stopCause({ type: 'chores.task', id: taskID })),
    stopInWriteThenFail: (taskID: string) =>
      testHost.write(chores, async (tx) => {
        await tx.stopCause({ type: 'chores.task', id: taskID });

        throw new Error('the port failed after the stop');
      }),
    orderMulch: async (taskID: string) => {
      const sent = await testHost
        .capability(undefined, { cause: [{ type: 'chores.task', id: taskID }] })
        .act('chores.order', {});

      invariant(sent.kind === 'sending', `the order ended ${sent.kind}`);

      await waitFor(async () => {
        const row = await testHost.store.withReadTransaction((tx) =>
          KERNEL_OWNER.toTables(tx)
            .selectFrom('kernel_sends')
            .select(['state', 'attempts'])
            .where('action_id', '=', sent.actionID)
            .executeTakeFirstOrThrow(),
        );

        expect(row).toStrictEqual({ state: 'queued', attempts: 1 });
      });
    },

    // Damages the start of each action of the operation.
    damageStarts: async (operation: string) => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('operation', '=', operation)
          .execute(),
      );

      for (const row of rows) {
        await seedDamagedClear(testHost.store, row.started_event_id);
      }
    },
    pause: () => owner.act('kernel.pause', {}),
    resume: () => owner.act('kernel.resume', {}),
    approveEach: async () => {
      const listed = await owner.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      for (const question of listed.value) {
        invariant(question.description.kind === 'drawn', 'each question draws its action');

        await owner.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        });
      }
    },
    readMows: async () => {
      const page = await owner.act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records
        .filter((record) => record.operation === 'chores.mow')
        .map((record) => [record.cause[0]?.id, record.result])
        .toSorted((left, right) => String(left).localeCompare(String(right)));
    },
    readOpenQuestions: async () => {
      const listed = await owner.act('kernel.questions', { state: 'open' });

      return listed.kind === 'done' ? listed.value.length : listed.kind;
    },
  };
}

test('#stopCause during a pause drops what the stopped task was approved for, and the other task runs its approval on resume', async () => {
  const ctx = await setupTest();

  await ctx.inTask('task-1').act('chores.mow', { lawn: 'front' });
  await ctx.inTask('task-2').act('chores.mow', { lawn: 'back' });
  await ctx.pause();
  await ctx.approveEach();
  await ctx.stopTask('task-1');
  await ctx.resume();
  await ctx.runWorker('kernel.due');

  const mows = await ctx.readMows();

  expect(mows).toStrictEqual([
    ['task-1', 'withdrawn'],
    ['task-2', 'done'],
  ]);
});

test('#stopCause withdraws the questions of the cause and counts its capabilities', async () => {
  const ctx = await setupTest();

  const task = ctx.inTask('task-1');

  await task.act('chores.mow', { lawn: 'back' });

  const stopped = await ctx.stopTask('task-1');
  const open = await ctx.readOpenQuestions();

  expect({ stopped, open }).toStrictEqual({
    stopped: {
      kind: 'done',
      actionID: expect.any(String),
      value: { withdrawn: 1, abandoned: 0, revoked: 1 },
      sources: [],
      changed: 'task-1',
    },
    open: 0,
  });
});

test('#stopCause ends the question and the send of its cause alone when the records of every action are damaged', async () => {
  const ctx = await setupTest();

  await ctx.inTask('task-1').act('chores.mow', { lawn: 'back' });
  await ctx.inTask('task-2').act('chores.mow', { lawn: 'front' });
  await ctx.orderMulch('task-1');
  await ctx.orderMulch('task-2');
  await ctx.damageStarts('chores.mow');
  await ctx.damageStarts('chores.order');

  const stopped = await ctx.stopInWrite('task-1');

  expect(stopped).toStrictEqual({
    withdrawnQuestions: 1,
    abandonedSends: 1,
    revokedCapabilities: 2,
  });
});

test('#stopCause ends a send whose action holds a result of a shape nixie never wrote', async () => {
  const ctx = await setupTest();

  ctx.stored.hasResults = false;

  await ctx.orderMulch('task-1');

  const stopped = await ctx.stopInWrite('task-1');

  expect(stopped).toStrictEqual({
    withdrawnQuestions: 0,
    abandonedSends: 1,
    revokedCapabilities: 1,
  });
});

test('#stopCause in a write transaction withdraws the questions of the cause and revokes its capabilities', async () => {
  const ctx = await setupTest();

  const task = ctx.inTask('task-1');

  await task.act('chores.mow', { lawn: 'back' });

  const stopped = await ctx.stopInWrite('task-1');
  const open = await ctx.readOpenQuestions();
  const after = await task.act('chores.water', { bed: 'herb' });

  expect({ stopped, open, after }).toStrictEqual({
    stopped: { withdrawnQuestions: 1, abandonedSends: 0, revokedCapabilities: 1 },
    open: 0,
    after: { kind: 'revoked', cause: { type: 'chores.task', id: 'task-1' } },
  });
});

test('#stopCause in a write transaction that rolls back leaves the questions open and the capabilities working', async () => {
  const ctx = await setupTest();

  const task = ctx.inTask('task-1');

  await task.act('chores.mow', { lawn: 'back' });
  await Promise.allSettled([ctx.stopInWriteThenFail('task-1')]);

  const open = await ctx.readOpenQuestions();
  const after = await task.act('chores.water', { bed: 'herb' });

  expect({ open, after }).toStrictEqual({
    open: 1,
    after: {
      kind: 'done',
      actionID: expect.any(String),
      value: { bed: 'herb' },
      sources: [],
      changed: 'herb',
    },
  });
});

test('it answers revoked, and prepares nothing, for a capability whose cause was stopped', async () => {
  const ctx = await setupTest();

  const task = ctx.inTask('task-1');

  await ctx.stopTask('task-1');

  const result = await task.act('chores.water', { bed: 'herb' });

  expect({ result, prepares: ctx.prepares }).toStrictEqual({
    result: { kind: 'revoked', cause: { type: 'chores.task', id: 'task-1' } },
    prepares: [],
  });
});

test('it ends as revoked, with no wait for its prepare, an action still preparing when its cause stops', async () => {
  const ctx = await setupTest();

  const watering = ctx.inTask('task-1').act('chores.water', { bed: 'held' });

  await waitFor(() => {
    expect(ctx.prepares).toStrictEqual(['held']);
  });

  await ctx.stopTask('task-1');

  const result = await watering;

  ctx.release();

  expect(result).toStrictEqual({
    kind: 'revoked',
    cause: { type: 'chores.task', id: 'task-1' },
  });
});

test('it ends revoked at apply an approved action that was preparing when its cause stopped', async () => {
  const ctx = await setupTest();

  await ctx.inTask('task-1').act('chores.mow', { lawn: 'held' });

  const approving = ctx.approveEach();

  await waitFor(() => {
    expect(ctx.prepares).toStrictEqual(['held']);
  });

  await ctx.stopTask('task-1');

  ctx.release();

  await approving;

  const mows = await ctx.readMows();

  expect(mows).toStrictEqual([['task-1', 'revoked']]);
});

test('it lets a capability in another cause act after a stop', async () => {
  const ctx = await setupTest();

  await ctx.stopTask('task-1');

  const result = await ctx.inTask('task-2').act('chores.water', { bed: 'herb' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { bed: 'herb' },
    sources: [],
    changed: 'herb',
  });
});
