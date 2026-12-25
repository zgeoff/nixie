import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionResult, OutboxReceipt, QuestionID } from '../types.ts';

interface LinedAct {
  readonly operation: `garden.${string}`;
  readonly options?: { readonly cause?: readonly SubjectRef[]; readonly once?: string };

  // Runs once the action has ended, before the round goes on.
  readonly after?: () => void;
}

async function setupTest() {
  // Each round, the worker acts through each operation the test lined up, and keeps each result.
  const lined: LinedAct[] = [];
  const acted: ActionResult[] = [];

  // Each call defines the feature again, as a new process does.
  const buildGarden = () => {
    const kit = defineFeature<object>()({
      name: 'garden',
      subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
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
        uses: [],
        price: 0,
      }),
      describe: () => ({ sentence: 'Order seeds.', fields: [] }),
      apply: (tx) => tx.send({}),
      send: {
        intent: z.object({}),
        retry: { kind: 'with-key', windowMs: 60_000 },
        attempt: () =>
          Promise.reject(new SendRefusedError('the shop is closed', { changed: 'nothing' })),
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

    const tend = kit.worker({
      name: 'tend',
      everyMs: 3_600_000,
      work: async (context) => {
        for (let next = lined.at(0); next !== undefined; next = lined.at(0)) {
          const result = await context.act(next.operation, {}, next.options);

          acted.push(result);
          next.after?.();

          await context.read(() => Promise.resolve());

          lined.shift();
        }
      },
    });

    return kit.feature({
      operations: { 'garden.plant': plant, 'garden.order': order, 'garden.weed': weed },
      workers: [tend],
    });
  };

  const receipts: OutboxReceipt[] = [];

  const testHost = await startTestHost({
    features: [buildGarden()],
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
    lineUp: (operation: LinedAct['operation'], more: Omit<LinedAct, 'operation'> = {}) => {
      lined.push({ operation, ...more });
    },
    crash: () => testHost.crash([buildGarden()]),
    readCauses: async () => {
      const page = await testHost.capability().act('kernel.activity', {});

      return page.kind === 'done' ? page.value.records.map((record) => record.cause) : [];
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
    clock: testHost.clock,
    stop: () => testHost.host.stop({ graceMs: 30_000 }),

    // Takes the store's one turn and keeps it until released, so the work queued behind waits.
    holdStore: () => {
      const entered = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      const held = testHost.store.withReadTransaction(async () => {
        entered.resolve();

        await gate.promise;
      });

      return {
        entered: entered.promise,
        release: () => {
          gate.resolve();

          return held;
        },
      };
    },

    // Starts nixie again, and returns when each question expired, earliest first.
    readExpiriesAfterRestart: async () => {
      const next = await testHost.restart();

      await waitForQuiet();

      const listed = await next.capability().act('kernel.questions', {});

      const questions = listed.kind === 'done' ? listed.value : [];

      return questions
        .flatMap((question) => (question.state.kind === 'expired' ? [question.state.atMs] : []))
        .toSorted((firstMs, secondMs) => firstMs - secondMs);
    },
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
    results: [{ kind: 'done', actionID: approved.actionID, value: null, sources: [], changed: '' }],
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

test('#kernel.due expires no other question and delivers no notice once nixie begins to stop, and does after the next start', async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.plant();

  await waitForQuiet();

  // The round reads the due questions, then expires each: a hold on each side of the read parks it at
  // its first expiry.
  const first = ctx.holdStore();

  await first.entered;

  ctx.clock.advance(5000);

  await waitForQuiet();

  const second = ctx.holdStore();

  void first.release();

  await second.entered;
  await waitForQuiet();

  const stopping = ctx.stop();

  void second.release();

  await stopping;

  const noticesAtStop = ctx.notices.length;

  ctx.clock.advance(1);

  const expiredAtMs = await ctx.readExpiriesAfterRestart();

  expect({
    noticesAtStop,
    expiredAtMs,
    noticesAfterStart: ctx.notices.length,
  }).toStrictEqual({ noticesAtStop: 0, expiredAtMs: [5000, 5001], noticesAfterStart: 2 });
});

test('#act acts as the feature through its own operation', async () => {
  const ctx = await setupTest();

  ctx.lineUp('garden.weed');

  await ctx.advance(3_600_000);

  const activity = await ctx.readActivity();

  expect({ acted: ctx.acted, activity }).toStrictEqual({
    acted: [{ kind: 'done', actionID: expect.any(String), value: null, sources: [], changed: '' }],
    activity: [['garden.weed', 'system/garden']],
  });
});

test('#act answers unreachable for an operation the feature does not own', async () => {
  const ctx = await setupTest();

  ctx.lineUp('garden.prune');

  await ctx.advance(3_600_000);

  expect(ctx.acted).toStrictEqual([{ kind: 'unreachable', operation: 'garden.prune' }]);
});

test('#act acts for the cause it is given', async () => {
  const ctx = await setupTest();

  const cause = [{ type: 'garden.bed', id: 'north' }];

  ctx.lineUp('garden.weed', { options: { cause } });

  await ctx.advance(3_600_000);

  const causes = await ctx.readCauses();

  expect({ kind: ctx.acted.map((result) => result.kind), causes }).toStrictEqual({
    kind: ['done'],
    causes: [cause],
  });
});

test('#act acts once under its key, though a crash cut the round after it', async () => {
  const ctx = await setupTest();

  const next = Promise.withResolvers<Awaited<ReturnType<typeof ctx.crash>>>();

  // Only the first round after the action is cut.
  const cuts = [
    () => {
      next.resolve(ctx.crash());
    },
  ];

  ctx.lineUp('garden.weed', {
    options: { once: 'spring' },
    after: () => cuts.shift()?.(),
  });

  void ctx.advance(3_600_000);

  const restarted = await next.promise;

  await waitForQuiet();

  restarted.clock.advance(3_600_000);

  await waitForQuiet();

  const page = await restarted.capability().act('kernel.activity', {});

  const actionIDs = ctx.acted.map((result) => ('actionID' in result ? result.actionID : null));

  expect({
    acted: ctx.acted.map((result) => result.kind),
    actions: new Set(actionIDs).size,
    records: page.kind === 'done' ? page.value.records.map((record) => record.operation) : [],
  }).toStrictEqual({
    acted: ['done', 'done'],
    actions: 1,
    records: ['garden.weed'],
  });
});
