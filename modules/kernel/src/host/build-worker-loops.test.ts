import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionResult, OutboxReceipt, QuestionID } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed, once the owner agrees.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // The shop refuses for good, so the order settles late and its thread gets a notice.
  const order = kit.operation({
    description: 'Orders seeds from a shop that refuses.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-shop' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Order seeds.', fields: [] }),
    apply: (tx) => tx.send({}),
    send: {
      intent: z.object({}),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () => Promise.reject(new SendRefusedError('the shop is closed')),
      record: () => Promise.resolve(),
    },
  });

  const weed = kit.operation({
    description: 'Weeds a bed.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Weed a bed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // Each round, the worker acts through each operation the test lined up, and keeps each result.
  const lined: `garden.${string}`[] = [];
  const acted: ActionResult[] = [];

  const tend = kit.worker({
    name: 'tend',
    everyMs: 3_600_000,
    work: async (context) => {
      for (const operation of lined.splice(0)) {
        const result = await context.act(operation, {});

        acted.push(result);
      }
    },
  });

  const receipts: OutboxReceipt[] = [];

  const testHost = await startTestHost({
    features: [
      kit.feature({
        operations: { 'garden.plant': plant, 'garden.order': order, 'garden.weed': weed },
        workers: [tend],
      }),
    ],
    workers: 'running',
    policy: (_wired, input) => {
      const reason = { text: 'the garden rules', credits: [] };

      if (input.operation === 'garden.plant' && input.check.kind === 'new') {
        return Promise.resolve({ kind: 'ask', reason, expiresAtMs: 5000 });
      }

      return Promise.resolve({ kind: 'allow', reason });
    },
    outbox: () => Promise.resolve(receipts.shift() ?? { kind: 'delivered' }),
  });

  await waitForQuiet();

  return {
    receipts,
    acted,
    lineUp: (operation: `garden.${string}`) => {
      lined.push(operation);
    },
    readActivity: async () => {
      const page = await testHost.capability().act('kernel.activity', {});

      return page.kind === 'done'
        ? page.value.records.map((record) => [record.operation, record.actorID])
        : [];
    },
    notices: testHost.notices,

    // The database refuses to mark a question expired, whichever part of the kernel tries.
    jamExpiry: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`
          create trigger jam_expiry before update of state on kernel_questions
          when new.state = 'expired'
          begin select raise(abort, 'the calendar is torn'); end
        `.execute(KERNEL_OWNER.toTables(tx));
      }),
    pause: () => testHost.capability().act('kernel.pause', {}),
    resume: () => testHost.capability().act('kernel.resume', {}),
    approve: async (questionID: QuestionID) => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      const questions = listed.kind === 'done' ? listed.value : [];
      const description = questions.find((question) => question.id === questionID)?.description;

      const answered = await testHost.capability().act('kernel.answer', {
        questionID,
        choice: 'approve',
        seenDescriptionVersion: description?.kind === 'drawn' ? description.version : null,
      });

      return answered.kind === 'done' ? answered.value.kind : answered.kind;
    },
    readFailingWorkers: async () => {
      const status = await testHost.capability().act('kernel.status', {});

      return status.kind === 'done' ? status.value.failing : [];
    },
    recordStatements: () => testHost.store.recordStatements(),
    plant: () => testHost.capability().act('garden.plant', {}),
    weed: () => testHost.capability().act('garden.weed', {}),
    order: async () => {
      await testHost.capability().act('garden.order', {});

      await waitForQuiet();
    },
    readQuestionStates: async () => {
      const listed = await testHost.capability().act('kernel.questions', {});

      return listed.kind === 'done' ? listed.value.map((question) => question.state.kind) : [];
    },
    advance: async (durationMs: number) => {
      await waitForQuiet();

      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
  };
}

test('#kernel.due expires a question at its expiry, and not before', async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.advance(4999);

  const before = await ctx.readQuestionStates();

  await ctx.advance(1);

  const after = await ctx.readQuestionStates();

  expect({ before, after }).toStrictEqual({ before: ['open'], after: ['expired'] });
});

test('#kernel.due delivers a late notice once its commit queues it, with the clock still', async () => {
  const ctx = await setupTest();

  await ctx.order();

  expect(ctx.notices).toHaveLength(1);
});

test('#kernel.due sleeps through a commit that touches no question, notice or hold', async () => {
  const ctx = await setupTest();

  const statements = ctx.recordStatements();

  await ctx.weed();

  await waitForQuiet();

  const noticeReads = statements.filter((statement) => statement.sql.includes('kernel_notices'));

  expect(noticeReads).toStrictEqual([]);
});

test('#kernel.due tries a waiting notice again at its next try, and not before', async () => {
  const ctx = await setupTest();

  ctx.receipts.push({ kind: 'wait', reason: 'the thread is busy' });

  await ctx.order();
  await ctx.advance(29_999);

  const before = ctx.notices.length;

  await ctx.advance(1);

  expect({ before, after: ctx.notices.length }).toStrictEqual({ before: 1, after: 2 });
});

test('#kernel.due gives a held approval again and delivers its late result in a round whose expiry fails', async () => {
  const ctx = await setupTest();

  await ctx.jamExpiry();
  await ctx.plant();

  const approved = await ctx.plant();

  invariant(approved.kind === 'asked', 'the rules ask before planting');

  await ctx.pause();

  const answer = await ctx.approve(approved.questionID);

  // The first round that finds the other question due.
  await ctx.advance(5000);
  await ctx.resume();

  await waitForQuiet();

  const before = ctx.notices.length;

  // The one round after the failed round's wait.
  await ctx.advance(1000);

  const failing = await ctx.readFailingWorkers();

  expect({
    answer,
    before,
    results: ctx.notices.map((notice) => notice.result),
    failing,
  }).toStrictEqual({
    answer: 'held',
    before: 0,
    results: [{ kind: 'done', actionID: approved.actionID, value: null, sources: [] }],
    failing: [
      {
        worker: 'kernel.due',
        times: 2,
        sinceMs: 5000,
        reason: expect.stringContaining('questions failed to expire'),
      },
    ],
  });
});

test('#act acts as the feature through its own operation', async () => {
  const ctx = await setupTest();

  ctx.lineUp('garden.weed');

  await ctx.advance(3_600_000);

  const activity = await ctx.readActivity();

  expect({ acted: ctx.acted, activity }).toStrictEqual({
    acted: [{ kind: 'done', actionID: expect.any(String), value: null, sources: [] }],
    activity: [['garden.weed', 'system/garden']],
  });
});

test('#act answers unreachable for an operation the feature does not own', async () => {
  const ctx = await setupTest();

  ctx.lineUp('garden.prune');

  await ctx.advance(3_600_000);

  expect(ctx.acted).toStrictEqual([{ kind: 'unreachable', operation: 'garden.prune' }]);
});
