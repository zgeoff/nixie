import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';

async function setupTest() {
  const delivered = Promise.withResolvers<undefined>();

  const kit = defineFeature<object>()({
    name: 'post',
    subjects: { board: { shortIDPrefix: 'brd' } },
    migrations: [],
  });

  const deliver = kit.operation({
    description: 'Posts a private note to the test service.',
    input: z.object({ text: z.string(), boardEventID: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    sources: (_output, reads) => reads,
    isPrivate: () => true,
    apply: async (tx, input) => {
      await tx.readPayload(input.boardEventID);

      return tx.send({ text: input.text });
    },
    send: {
      intent: z.object({ text: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: async () => {
        await delivered.promise;

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  // The service refuses for good, and its refusal quotes the service's own words.
  const refuse = kit.operation({
    description: 'Posts a note the test service refuses.',
    input: z.object({ text: z.string(), refusal: z.string(), boardEventID: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    sources: (_output, reads) => reads,
    apply: async (tx, input) => {
      await tx.readPayload(input.boardEventID);

      return tx.send({ refusal: input.refusal });
    },
    send: {
      intent: z.object({ refusal: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: (intent) => Promise.reject(new SendRefusedError(intent.refusal)),
      record: () => Promise.resolve(),
    },
  });

  const attemptStarted = Promise.withResolvers<undefined>();
  const answer = Promise.withResolvers<() => Promise<unknown>>();

  // What the held note's record step does once the send has ended.
  const ledger: { record: (openBoard: () => Promise<unknown>) => Promise<void> } = {
    record: () => Promise.resolve(),
  };

  // The attempt waits for the test's answer, so a test can forget while it is out.
  const hold = kit.operation({
    description: 'Posts a note to a test service that answers when the test says.',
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

      return tx.send({ board: input.boardEventID });
    },
    send: {
      intent: z.object({ board: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: async () => {
        attemptStarted.resolve(undefined);

        const reply = await answer.promise;

        return reply();
      },
      record: (tx) =>
        ledger.record(() =>
          tx.append({ kind: 'post.board-opened', subject: tx.newSubject('post.board') }),
        ),
    },
  });

  const post = kit.feature({
    operations: { 'post.deliver': deliver, 'post.refuse': refuse, 'post.hold': hold },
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

  const testHost = await startTestHost({
    features: [post],
    scrubText: (text) => text.replaceAll('hose-key-77', '[cut]'),
  });

  return {
    ...testHost,
    ledger,
    deliver: () => {
      delivered.resolve(undefined);
    },

    // The database refuses every new board.
    jamBoards: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`
          create trigger jam_boards before insert on events_log when new.kind = 'post.board-opened'
          begin select raise(abort, 'the disk is full'); end
        `.execute(EVENTS_OWNER.toTables(tx));
      }),
    openBoard: () =>
      testHost.write(post, (tx) =>
        tx.append({ kind: 'post.board-opened', subject: tx.newSubject('post.board'), payload: {} }),
      ),
    post: (text: string, boardEventID: string, waitForOutcomeMs: number) =>
      testHost.capability().act('post.deliver', { text, boardEventID }, { waitForOutcomeMs }),
    refuse: (text: string, refusal: string, boardEventID: string) =>
      testHost
        .capability()
        .act('post.refuse', { text, refusal, boardEventID }, { waitForOutcomeMs: 5000 }),
    holdLate: async (boardEventID: string) => {
      const sending = await testHost.capability().act('post.hold', { boardEventID });

      invariant(
        sending.kind === 'sending',
        `a send with no wait answers sending, got ${sending.kind}`,
      );

      await attemptStarted.promise;

      return sending.actionID;
    },
    answerAttempt: (reply: () => Promise<unknown>) => {
      answer.resolve(reply);
    },
    settlesAgain: (actionID: string) =>
      waitFor(async () => {
        const payloads = await testHost.readActionPayloads(actionID);

        expect(payloads.settled).toMatchObject({
          kind: 'present',
          payload: { result: { kind: 'sent' } },
        });
      }),
    waitForRetry: () =>
      waitFor(async () => {
        const send = await testHost.store.withReadTransaction((tx) =>
          KERNEL_OWNER.toTables(tx)
            .selectFrom('kernel_sends')
            .select(['state', 'refused_keys'])
            .executeTakeFirst(),
        );

        expect(send).toMatchObject({ state: 'queued', refused_keys: 1 });
      }),
    forgetAction: (actionID: string) =>
      testHost
        .capability()
        .act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    forgetBoard: (boardID: string) =>
      testHost.write(post, (tx) => tx.forget({ type: 'post.board', id: boardID })),
    readIntentKinds: async () => {
      const payloads = await testHost.readKindPayloads('kernel.send-queued');

      return payloads.map((payload) => payload.kind);
    },
    readOutcomePayloads: () => testHost.readKindPayloads('kernel.send-outcome'),
    readTextsInFile: (texts: readonly string[]) => {
      const bytes = new TextDecoder('latin1').decode(testHost.store.readBytes());

      return texts.filter((text) => bytes.includes(text));
    },
    readSettledAfterRestart: async (actionID: string) => {
      const restarted = await testHost.restart();
      const payloads = await restarted.readActionPayloads(actionID);

      return payloads.settled;
    },
    settlesAsSent: (actionID: string) =>
      waitFor(async () => {
        const payloads = await testHost.readActionPayloads(actionID);

        expect(payloads.settled).toMatchObject({ payload: { result: { kind: 'sent' } } });
      }),
  };
}

test('it keeps the sources and privacy of a send that answers within the wait', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  ctx.deliver();

  const result = await ctx.post('north', board.eventID, 5000);

  expect(result).toStrictEqual({
    kind: 'sent',
    actionID: expect.any(String),
    outcome: { kind: 'done', sent: null, confirmedBy: null },
    sources: [board.subject],
    isPrivate: true,
  });
});

test('it keeps the sources and privacy of a late outcome across a restart', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const sending = await ctx.post('north', board.eventID, 0);

  invariant(sending.kind === 'sending', `a send with no wait answers sending, got ${sending.kind}`);

  ctx.deliver();

  await ctx.settlesAsSent(sending.actionID);

  const settled = await ctx.readSettledAfterRestart(sending.actionID);

  expect(settled).toStrictEqual({
    kind: 'present',
    payload: {
      result: {
        kind: 'sent',
        actionID: sending.actionID,
        outcome: { kind: 'done', sent: null, confirmedBy: null },
        sources: [{ type: 'post.board', id: board.subject.id }],
        isPrivate: true,
      },
    },
  });
});

test('it gives the caller the reason a send failed', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const result = await ctx.refuse('south', 'the service says the bed is flooded', board.eventID);

  expect(result).toStrictEqual({
    kind: 'sent',
    actionID: expect.any(String),
    outcome: { kind: 'failed', reason: 'the service says the bed is flooded' },
    sources: [board.subject],
  });
});

test('it scrubs the reason a send failed before the log keeps it', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuse('south', 'the service wants hose-key-77', board.eventID);

  const outcomes = await ctx.readOutcomePayloads();

  expect(outcomes).toStrictEqual([
    { kind: 'present', payload: { reason: 'the service wants [cut]' } },
  ]);
});

test('it keeps the reason a send failed out of the database file', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuse('south', 'the service says marker-refusal-7301', board.eventID);

  expect(ctx.readTextsInFile(['marker-refusal-7301', 'kernel.send-outcome'])).toStrictEqual([
    'kernel.send-outcome',
  ]);
});

test('it erases the outcome of a send with the action a forget erases', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuse('west', 'the service says no', board.eventID);
  await ctx.forgetBoard(board.subject.id);

  const outcomes = await ctx.readOutcomePayloads();

  expect(outcomes).toStrictEqual([
    { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
  ]);
});

test('it records a send that fails after a forget erased its action, with none of its words', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  await ctx.forgetBoard(board.subject.id);

  ctx.answerAttempt(() =>
    Promise.reject(new SendRefusedError('the service refused marker-late-6620')),
  );

  await ctx.settlesAgain(actionID);
  await ctx.runWorker('kernel.due');

  const reason = 'The reason was erased with the action.';

  const outcomes = await ctx.readOutcomePayloads();
  const payloads = await ctx.readActionPayloads(actionID);

  expect({
    outcomes,
    settled: payloads.settled,
    notices: ctx.notices.map((notice) => notice.result),
  }).toStrictEqual({
    outcomes: [{ kind: 'present', payload: { reason } }],
    settled: {
      kind: 'present',
      payload: {
        result: { kind: 'sent', actionID, outcome: { kind: 'failed', reason } },
      },
    },
    notices: [{ kind: 'sent', actionID, outcome: { kind: 'failed', reason } }],
  });
});

test('it records a send that lands after a forget erased its action, without the service reply', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  await ctx.forgetBoard(board.subject.id);

  ctx.answerAttempt(() => Promise.resolve({ receipt: 'marker-receipt-6621' }));

  await ctx.settlesAgain(actionID);

  const outcome = { kind: 'done', sent: null, confirmedBy: null };

  const outcomes = await ctx.readOutcomePayloads();
  const payloads = await ctx.readActionPayloads(actionID);

  expect({
    outcomes,
    settled: payloads.settled,
  }).toStrictEqual({
    outcomes: [{ kind: 'present', payload: { sent: null } }],
    settled: {
      kind: 'present',
      payload: { result: { kind: 'sent', actionID, outcome } },
    },
  });
});

test('it forgets an action whose send waits even when its feature cannot record that the send ended', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  ctx.answerAttempt(() =>
    Promise.reject(new SendRefusedError('the service is busy', { canClear: true })),
  );

  await ctx.waitForRetry();

  ctx.ledger.record = () => Promise.reject(new Error('the ledger is full'));

  const forgotten = await ctx.forgetAction(actionID);

  expect(forgotten).toMatchObject({ kind: 'done', value: { abandonedSends: 1 } });
});

test('it fails a forget, and keeps the send, when the store fails as its feature records the end', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  ctx.answerAttempt(() =>
    Promise.reject(new SendRefusedError('the service is busy', { canClear: true })),
  );

  await ctx.waitForRetry();
  await ctx.jamBoards();

  ctx.ledger.record = async (openBoard) => {
    await openBoard();
  };

  await Promise.allSettled([ctx.forgetAction(actionID)]);

  const intents = await ctx.readIntentKinds();
  const payloads = await ctx.readActionPayloads(actionID);

  expect({ intents, settled: payloads.settled?.kind }).toStrictEqual({
    intents: ['present'],
    settled: 'present',
  });
});

test('it erases what an ended send was to say when its action is forgotten', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();

  await ctx.refuse('west', 'the service says marker-said-8802', board.eventID);

  const before = await ctx.readIntentKinds();

  await ctx.forgetBoard(board.subject.id);

  expect({
    before,
    after: await ctx.readIntentKinds(),
    texts: ctx.readTextsInFile(['marker-said-8802']),
  }).toStrictEqual({ before: ['present'], after: ['erased'], texts: [] });
});

test('it keeps what a send is to say while its attempt is out, and erases it as the send ends', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  await ctx.forgetBoard(board.subject.id);

  const whileOut = await ctx.readIntentKinds();

  ctx.answerAttempt(() => Promise.resolve(null));

  await ctx.settlesAgain(actionID);

  expect({ whileOut, ended: await ctx.readIntentKinds() }).toStrictEqual({
    whileOut: ['present'],
    ended: ['erased'],
  });
});

test('it erases what a feature records of a send that ends after its action was forgotten', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  ctx.ledger.record = async (openBoard) => {
    await openBoard();
  };

  await ctx.forgetAction(actionID);

  ctx.answerAttempt(() => Promise.resolve(null));

  await ctx.settlesAgain(actionID);

  const boards = await ctx.readKindPayloads('post.board-opened');

  // The first board is no part of the action, so it stays.
  expect(boards.map((payload) => payload.kind)).toStrictEqual(['present', 'erased']);
});

test('it erases what a send that a forget calls off was to say', async () => {
  const ctx = await setupTest();
  const board = await ctx.openBoard();
  const actionID = await ctx.holdLate(board.eventID);

  ctx.answerAttempt(() =>
    Promise.reject(new SendRefusedError('the service is busy', { canClear: true })),
  );

  await ctx.waitForRetry();
  await ctx.forgetAction(actionID);

  const kinds = await ctx.readIntentKinds();

  expect(kinds).toStrictEqual(['erased']);
});
