import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { KernelWriteTx, Notices } from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { readTestKernel } from '../test-utils/read-test-kernel.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { LateNotice, OutboxReceipt } from '../types.ts';
import { createNotices } from './create-notices.ts';

type Reply = () => OutboxReceipt;

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: { letter: { shortIDPrefix: 'ltr', forget: 'plain' } },
    migrations: [],
  });

  const post = kit.operation({
    description: 'Posts a letter, once you agree.',
    input: z.object({ to: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Post a letter to ${input.to}.`, fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  const ship = kit.operation({
    description: 'Ships a parcel, once you agree.',
    input: z.object({ to: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'service', id: 'carrier' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Ship a parcel to ${input.to}.`, fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: z.object({ to: z.string() }),
      retry: { kind: 'never' },
      attempt: () =>
        Promise.reject(
          new SendRefusedError('the van is full', { changed: 'nothing', canClear: true }),
        ),
      record: () => Promise.resolve(),
    },
  });

  const replies: Reply[] = [];

  // Writes down each notice before it replies, so a test sees whether that write stays.
  const receive = kit.port(async (tx, notice: LateNotice) => {
    await tx.append({
      kind: 'mail.notice-received',
      subject: tx.newSubject('mail.letter'),
      copies: [],
      payload: { actionID: notice.actionID },
    });

    const reply = replies.shift();

    return reply === undefined ? { kind: 'delivered' as const } : reply();
  });

  const testHost = await startTestHost({
    features: [
      kit.feature({
        operations: { 'mail.post': post, 'mail.ship': ship },
        projections: [
          kit.projection({
            name: 'letters',
            version: 1,
            kinds: ['mail.notice-received'],
            reset: () => Promise.resolve(),
            apply: () => Promise.resolve(),
            forget: () => Promise.resolve(),
          }),
        ],
      }),
    ],
    startMs: 1_000_000,
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation.startsWith('mail.') && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'letters ask', credits: [] },
      }),
    outbox: receive,
  });

  const you = testHost.capability();

  return {
    ...testHost,
    replies,

    // Rejects a letter, so its asker is due a notice.
    rejectLetter: async () => {
      const asked = await you.act('mail.post', { to: 'fern@example.test' });

      invariant(asked.kind === 'asked', `the letter ended ${asked.kind}`);

      await you.act('kernel.answer', {
        questionID: asked.questionID,
        choice: 'reject',
        seenDescriptionVersion: null,
      });

      return asked.actionID;
    },

    // Asks about a letter whose record is then damaged.
    askDamaged: async () => {
      const asked = await you.act('mail.post', { to: 'moss@example.test' });

      invariant(asked.kind === 'asked', `the letter ended ${asked.kind}`);

      const row = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('started_event_id')
          .where('action_id', '=', asked.actionID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.started_event_id);

      return asked.actionID;
    },

    // Damages the record of the one answer given so far.
    damageAnswer: async () => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'kernel.question-answered')
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.event_id);
    },

    // Approves a parcel that the carrier has no room for yet, so its send waits.
    approveParcel: async () => {
      const asked = await you.act('mail.ship', { to: 'fern@example.test' });
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(asked.kind === 'asked' && listed.kind === 'done', 'the parcel asked');

      const description = listed.value[0]?.description;

      invariant(description?.kind === 'drawn', 'the card shows the parcel');

      await you.act('kernel.answer', {
        questionID: asked.questionID,
        choice: 'approve',
        seenDescriptionVersion: description.version,
      });

      await waitForQuiet();

      return asked.actionID;
    },
    pause: () => you.act('kernel.pause', {}),

    // Runs the notices on their own, as the kernel's other areas call them.
    writeNotices: async (work: (notices: Notices, ktx: KernelWriteTx) => Promise<void>) => {
      const context = await readTestKernel(testHost, (kernel) => Promise.resolve(kernel));

      const notices = createNotices(context, () => {
        throw new Error('neither queueing a notice nor taking one reads another area');
      });

      await context.write((ktx) => work(notices, ktx));
    },
    forgetAction: (actionID: string) =>
      you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    readNotices: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_notices').selectAll().execute(),
      ),
    readReceived: () => testHost.readKindPayloads('mail.notice-received'),
    readWaits: () => testHost.readKindPayloads('kernel.notice-waiting'),
  };
}

test('it delivers a notice once, and keeps what its receiver wrote', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();

  await ctx.runWorker('kernel.due');
  await ctx.runWorker('kernel.due');

  const received = await ctx.readReceived();

  expect({ notices: ctx.notices, received }).toStrictEqual({
    notices: [
      {
        actionID,
        operation: 'mail.post',
        once: null,
        cause: [],
        result: { kind: 'rejected', actionID, byActorID: 'owner' },
        question: { shortID: expect.stringMatching(/^qst_/u) },
      },
    ],
    received: [{ kind: 'present', payload: { actionID } }],
  });
});

test('#notifyLate queues no second notice for an action while one waits', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();

  await ctx.writeNotices((notices, ktx) => notices.notifyLate(ktx, actionID));

  const notices = await ctx.readNotices();

  expect(notices).toMatchObject([{ action_id: actionID, state: 'pending', attempts: 0 }]);
});

test('#notifyLate queues a new notice after the last was delivered, and holds it back for a caller that may still take it', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();

  await ctx.runWorker('kernel.due');
  await ctx.writeNotices((notices, ktx) => notices.notifyLate(ktx, actionID, 5000));
  await ctx.runWorker('kernel.due');

  const early = ctx.notices.length;

  ctx.clock.advance(5000);

  await ctx.runWorker('kernel.due');

  expect({ early, due: ctx.notices.length }).toStrictEqual({ early: 1, due: 2 });
});

test('#take ends the pending notice, so nothing is delivered', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();

  await ctx.writeNotices((notices, ktx) => notices.take(ktx, actionID));
  await ctx.runWorker('kernel.due');

  expect(ctx.notices).toStrictEqual([]);
});

test('it delivers the result as it stands at delivery, without what a forget erased since', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();

  await ctx.forgetAction(actionID);
  await ctx.runWorker('kernel.due');

  expect(ctx.notices.map((notice) => notice.result)).toStrictEqual([
    { kind: 'failed', actionID, reason: 'the record of this action was forgotten' },
  ]);
});

test('it says what withdrew the question when a forget erased the action it held', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.askDamaged();

  await ctx.forgetAction(actionID);
  await ctx.runWorker('kernel.due');

  expect(ctx.notices.map((notice) => notice.question)).toStrictEqual([
    {
      shortID: expect.stringMatching(/^qst_/u),
      withdrawnBy: { kind: 'forget', subject: { type: 'kernel.action', id: actionID } },
    },
  ]);
});

test('it delivers the notice of a forgotten action whose record was damaged, and the notices beside it', async () => {
  const ctx = await setupTest();
  const damagedID = await ctx.askDamaged();

  await ctx.forgetAction(damagedID);

  const rejectedID = await ctx.rejectLetter();

  await ctx.runWorker('kernel.due');

  expect(
    ctx.notices.map((notice) => ({ actionID: notice.actionID, result: notice.result?.kind })),
  ).toIncludeSameMembers([
    { actionID: damagedID, result: 'failed' },
    { actionID: rejectedID, result: 'rejected' },
  ]);
});

test('it delivers the notice of an approved action whose answer has a damaged record, and the notices beside it', async () => {
  const ctx = await setupTest();
  const approvedID = await ctx.approveParcel();

  await ctx.damageAnswer();
  await ctx.forgetAction(approvedID);

  const rejectedID = await ctx.rejectLetter();

  await ctx.runWorker('kernel.due');

  expect(
    ctx.notices.map((notice) => ({
      actionID: notice.actionID,
      approvedAtMs: notice.question?.approvedAtMs,
    })),
  ).toIncludeSameMembers([
    { actionID: approvedID, approvedAtMs: undefined },
    { actionID: rejectedID, approvedAtMs: undefined },
  ]);
});

test('it says what holds a send that waits as the notice is delivered', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.approveParcel();

  await ctx.writeNotices((notices, ktx) => notices.notifyLate(ktx, actionID));
  await ctx.pause();
  await ctx.runWorker('kernel.due');

  expect(ctx.notices.map((notice) => notice.result)).toMatchObject([
    { kind: 'sending', heldBy: [{ reason: 'kernel.paused' }] },
  ]);
});

test('it drops the notice of an action with no row, and tells its receiver nothing', async () => {
  const ctx = await setupTest();

  const actionID = QUESTION_SCHEMAS.actionID.parse('action-with-no-row');

  await ctx.writeNotices((notices, ktx) => notices.notifyLate(ktx, actionID));
  await ctx.runWorker('kernel.due');

  const notices = await ctx.readNotices();

  expect({ notices, received: ctx.notices }).toStrictEqual({
    notices: [
      expect.objectContaining({
        action_id: actionID,
        state: 'dropped',
        last_reason: 'the action is gone',
      }),
    ],
    received: [],
  });
});

test.each<{ name: string; reply: Reply; reason: string }>([
  {
    name: 'asks to wait',
    reply: () => ({ kind: 'wait', reason: 'the thread is busy' }),
    reason: 'the thread is busy',
  },
  {
    name: 'throws',
    reply: () => {
      throw new Error('the receiver broke');
    },
    reason: 'the receiver broke',
  },
])(
  'it rolls back the writes of a receiver that $name, seals its reason and tries again in 30 seconds',
  async (row) => {
    const ctx = await setupTest();

    await ctx.rejectLetter();

    ctx.replies.push(row.reply);

    await ctx.runWorker('kernel.due');

    const notices = await ctx.readNotices();
    const received = await ctx.readReceived();
    const waits = await ctx.readWaits();

    expect({ notices, received, waits }).toStrictEqual({
      notices: [
        expect.objectContaining({
          state: 'pending',
          attempts: 1,
          next_attempt_at_ms: 1_030_000,
          last_reason: null,
        }),
      ],
      received: [],
      waits: [{ kind: 'present', payload: { reason: row.reason } }],
    });
  },
);

test('it delivers a notice queued before a restart', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.rejectLetter();
  const restarted = await ctx.restart();

  await restarted.runWorker('kernel.due');

  expect(ctx.notices.map((notice) => notice.actionID)).toStrictEqual([actionID]);
});
