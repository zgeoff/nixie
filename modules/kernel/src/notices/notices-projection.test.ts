import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { createProjectionStore } from '../test-utils/create-projection-store.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { OutboxReceipt } from '../types.ts';
import { NOTICES_PROJECTION } from './notices-projection.ts';

type Reply = () => Promise<OutboxReceipt>;

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'post',
    subjects: { board: { shortIDPrefix: 'brd', forget: 'plain' } },
    migrations: [],
  });

  // The service refuses for good, so the action settles late and its thread gets a notice.
  const refuse = kit.operation({
    description: 'Posts a note the test service refuses.',
    input: z.object({ boardEventID: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Post a note.', fields: [] }),
    sources: (_output, reads) => reads,
    apply: async (tx, input) => {
      await tx.readPayload(input.boardEventID);

      return tx.send({ board: input.boardEventID });
    },
    send: {
      intent: z.object({ board: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () =>
        Promise.reject(new SendRefusedError('the service says no', { changed: 'nothing' })),
      record: () => Promise.resolve(),
    },
  });

  const post = kit.feature({
    operations: { 'post.refuse': refuse },
    projections: [
      kit.projection({
        name: 'boards',
        version: 1,
        kinds: ['post.board-opened'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const replies: Reply[] = [];

  const testHost = await startTestHost({
    features: [post],
    outbox: () => (replies.shift() ?? (() => Promise.resolve({ kind: 'delivered' })))(),
  });

  return {
    ...testHost,
    replies,
    openBoard: () =>
      testHost.write(post, (tx) =>
        tx.append({
          kind: 'post.board-opened',
          subject: tx.newSubject('post.board'),
          copies: [],
          payload: {},
        }),
      ),
    refuseLate: async (boardEventID: string) => {
      const sending = await testHost.capability().act('post.refuse', { boardEventID });

      invariant(
        sending.kind === 'sending',
        `a send with no wait answers sending, got ${sending.kind}`,
      );

      await waitFor(async () => {
        const payloads = await testHost.readActionPayloads(sending.actionID);

        expect(payloads.settled).toMatchObject({ payload: { result: { kind: 'sent' } } });
      });

      return sending.actionID;
    },
    deliverDue: () => testHost.runWorker('kernel.due'),
    forgetAction: (actionID: string) =>
      testHost
        .capability()
        .act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    readWaitPayloads: () => testHost.readKindPayloads('kernel.notice-waiting'),
    readTextsInFile: (texts: readonly string[]) => {
      const bytes = new TextDecoder('latin1').decode(testHost.store.readBytes());

      return texts.filter((text) => bytes.includes(text));
    },
  };
}

test('it keeps the reason a receiver waited for out of the database file', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuseLate(board.eventID);

  ctx.replies.push(() =>
    Promise.resolve({ kind: 'wait', reason: 'the thread holds marker-wait-4419' }),
  );

  await ctx.deliverDue();

  expect(ctx.readTextsInFile(['marker-wait-4419', 'kernel.notice-waiting'])).toStrictEqual([
    'kernel.notice-waiting',
  ]);
});

test('it keeps the error of a receiver that threw out of the database file', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuseLate(board.eventID);

  ctx.replies.push(() => Promise.reject(new Error('the thread broke on marker-throw-5583')));

  await ctx.deliverDue();

  expect(ctx.readTextsInFile(['marker-throw-5583', 'kernel.notice-waiting'])).toStrictEqual([
    'kernel.notice-waiting',
  ]);
});

test('it erases each wait of a notice when its action is forgotten', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.refuseLate(board.eventID);

  ctx.replies.push(() => Promise.resolve({ kind: 'wait', reason: 'the thread is busy' }));

  await ctx.deliverDue();

  ctx.clock.advance(3_600_000);
  ctx.replies.push(() => Promise.resolve({ kind: 'wait', reason: 'the thread is still busy' }));

  await ctx.deliverDue();
  await ctx.forgetAction(actionID);

  const waits = await ctx.readWaitPayloads();

  expect(waits).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
    { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
  ]);
});

test('it rebuilds the same notice row after its waits are forgotten', async () => {
  const store = await createProjectionStore({
    owner: KERNEL_OWNER,
    projection: NOTICES_PROJECTION,
    readRows: (db) => db.selectFrom('kernel_notices').selectAll().execute(),
  });

  const subject = { type: 'kernel.notice', id: 'n-1' };

  await store.append({ kind: 'kernel.notice-queued', subject, clear: { actionID: 'a-1' } }, 1000);

  const wait = await store.append(
    {
      kind: 'kernel.notice-waiting',
      subject,
      clear: { attempts: 1, nextAttemptAtMs: 5000 },
      payload: { reason: 'the thread is busy' },
    },
    2000,
  );

  await store.append(
    { kind: 'kernel.notice-waiting', subject, clear: { attempts: 2, nextAttemptAtMs: 9000 } },
    3000,
  );

  await store.erase({ eventID: wait.eventID });

  const rows = await store.readLiveAndRebuilt();

  expect(rows.live).toMatchObject([{ attempts: 2, next_attempt_at_ms: 9000 }]);
  expect(rows.rebuilt).toStrictEqual(rows.live);
});
