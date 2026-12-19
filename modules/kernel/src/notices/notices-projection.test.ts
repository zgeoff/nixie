import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { OutboxReceipt } from '../types.ts';

type Reply = () => Promise<OutboxReceipt>;

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'post',
    subjects: { board: { shortIDPrefix: 'brd' } },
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
    }),
    describe: () => ({ sentence: 'Post a note.', fields: [] }),
    sources: (_output, reads) => reads,
    apply: async (tx, input) => {
      await tx.readPayload(input.boardEventID);

      tx.send({ board: input.boardEventID });

      return done(null);
    },
    send: {
      intent: z.object({ board: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () => Promise.reject(new SendRefusedError('the service says no')),
      record: () => Promise.resolve(),
    },
  });

  const post = kit.feature({
    operations: { 'post.refuse': refuse },
    projections: [
      kit.projection({
        name: 'boards',
        version: '1',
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
        tx.append({ kind: 'post.board-opened', subject: tx.newSubject('post.board'), payload: {} }),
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
    },
    deliverDue: () => testHost.runWorker('kernel.due'),
    forgetBoard: (boardID: string) =>
      testHost.write(post, (tx) => tx.forget({ type: 'post.board', id: boardID })),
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

test('it erases each wait of a notice with the action a forget erases', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuseLate(board.eventID);

  ctx.replies.push(() => Promise.resolve({ kind: 'wait', reason: 'the thread is busy' }));

  await ctx.deliverDue();

  ctx.clock.advance(3_600_000);
  ctx.replies.push(() => Promise.resolve({ kind: 'wait', reason: 'the thread is still busy' }));

  await ctx.deliverDue();
  await ctx.forgetBoard(board.subject.id);

  const waits = await ctx.readWaitPayloads();

  expect(waits).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number) },
    { kind: 'erased', erasedAtMs: expect.any(Number) },
  ]);
});
