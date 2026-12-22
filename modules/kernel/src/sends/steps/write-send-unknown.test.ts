import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readClosed } from '../../questions/read-closed.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { readTestKernel } from '../../test-utils/read-test-kernel.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID } from '../../types.ts';
import { buildTestCourier } from '../test-utils/build-test-courier.ts';
import type { Mailbox } from '../test-utils/build-test-courier.ts';

async function setupTest() {
  const mailbox: Mailbox = {
    deliver: () => Promise.reject(new Error('socket hang up')),
    look: () => Promise.resolve({ kind: 'unknown' }),
    file: () => Promise.resolve(),
    requests: [],
    looks: [],
  };

  const courier = buildTestCourier(mailbox);

  const testHost = await startTestHost({ features: [courier] });

  const you = testHost.capability();

  const readQuestions = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    return listed.value;
  };

  return {
    ...testHost,
    mailbox,
    you,
    readQuestions,
    readClosed: (actionID: ActionID) =>
      readTestKernel(testHost, (context, ktx) => readClosed(ktx, context, actionID)),
    readSendState: async () => {
      const send = await testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').select('state').executeTakeFirst(),
      );

      return send?.state;
    },

    stopRun: (runID: string) =>
      testHost.write(courier, (tx) => tx.stopCause({ type: 'courier.note', id: runID })),

    // Mails a letter in a run whose answer never comes, and waits for the question about it.
    loseMail: async () => {
      const mailed = await testHost
        .capability(['courier.mail'], { cause: [{ type: 'courier.note', id: 'run-1' }] })
        .act('courier.mail', { to: 'fern@example.test' });

      invariant(mailed.kind === 'sending', mailed.kind);

      await waitFor(async () => {
        testHost.clock.advance(300_000);

        const open = await readQuestions();

        expect(open).toHaveLength(1);
      });

      return mailed.actionID;
    },
  };
}

test('it offers only the answers that settle a send with an unknown result once its action is forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.loseMail();

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const questions = await ctx.readQuestions();

  expect(questions.map((question) => question.choices.map((choice) => choice.label))).toStrictEqual(
    [['It happened', 'Drop it']],
  );
});

test.each([
  ['happened', 'done'],
  ['drop', 'abandoned'],
] as const)(
  'it settles a send with an unknown result, whose action is forgotten, on the answer %s',
  async (choice, state) => {
    const ctx = await setupTest();
    const actionID = await ctx.loseMail();

    await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

    const [question] = await ctx.readQuestions();

    invariant(question !== undefined, 'a question is open');

    await ctx.you.act('kernel.answer', {
      questionID: question.id,
      choice,
      seenDescriptionVersion: null,
    });

    expect({
      state: await ctx.readSendState(),
      open: await ctx.readQuestions(),
    }).toStrictEqual({ state, open: [] });
  },
);

test('it drops a send with an unknown result, whose action is forgotten, even when its feature cannot record the drop', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.loseMail();

  ctx.mailbox.strike = () => Promise.reject(new Error('the mail archive is full'));

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const [question] = await ctx.readQuestions();

  invariant(question !== undefined, 'a question is open');

  await ctx.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'drop',
    seenDescriptionVersion: null,
  });

  expect({
    state: await ctx.readSendState(),
    open: await ctx.readQuestions(),
  }).toStrictEqual({ state: 'abandoned', open: [] });
});

test.each([
  ['happened', 'done'],
  ['drop', 'abandoned'],
] as const)(
  'it settles a send with an unknown result, whose operation has gone, on the answer %s',
  async (choice, state) => {
    const ctx = await setupTest();

    await ctx.loseMail();

    const bare = await ctx.restart([]);

    const you = bare.host.capability({ id: 'owner', label: 'Owner' }, [
      'kernel.answer',
      'kernel.questions',
    ]);

    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    const [question] = listed.value;

    invariant(question?.description.kind === 'drawn', 'the question shows the words it kept');

    await you.act('kernel.answer', {
      questionID: question.id,
      choice,
      seenDescriptionVersion: question.description.version,
    });

    const settled = await ctx.readSendState();

    expect(settled).toBe(state);
  },
);

test('it sends once more when you answer Send it again, and settles the send', async () => {
  const ctx = await setupTest();

  await ctx.loseMail();

  const attemptsBefore = ctx.mailbox.requests.length;

  ctx.mailbox.deliver = () => Promise.resolve('msg-1');

  const [question] = await ctx.readQuestions();

  invariant(question?.description.kind === 'drawn', 'a question shows the mail');

  const again = question.choices.find((choice) => choice.label === 'Send it again');

  invariant(again !== undefined, 'the question offers to send it again');

  await ctx.you.act('kernel.answer', {
    questionID: question.id,
    choice: again.choice,
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    const state = await ctx.readSendState();

    expect(state).toBe('done');
  });

  const open = await ctx.readQuestions();

  expect({ requests: ctx.mailbox.requests.length, open }).toStrictEqual({
    requests: attemptsBefore + 1,
    open: [],
  });
});

test('it keeps asking about a send with an unknown result when its run stops', async () => {
  const ctx = await setupTest();

  await ctx.loseMail();

  const before = await ctx.readQuestions();

  await ctx.stopRun('run-1');

  expect({
    state: await ctx.readSendState(),
    open: await ctx.readQuestions(),
  }).toStrictEqual({ state: 'unknown', open: before });
});

test('it says that a send you drop may have gone', async () => {
  const ctx = await setupTest();

  await ctx.loseMail();

  const [question] = await ctx.readQuestions();

  invariant(question !== undefined, 'a question is open');

  const answered = await ctx.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'drop',
    seenDescriptionVersion: null,
  });

  expect(answered).toMatchObject({
    value: {
      kind: 'answered',
      result: { outcome: { kind: 'abandoned', by: 'owner', mayHaveGone: true } },
    },
  });
});

test('#readClosed reads no approval in an answer that an unknown send happened', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.loseMail();
  const [question] = await ctx.readQuestions();

  invariant(question !== undefined, 'a question is open');

  await ctx.you.act('kernel.answer', {
    questionID: question.id,
    choice: 'happened',
    seenDescriptionVersion:
      question.description.kind === 'drawn' ? question.description.version : null,
  });

  const closed = await ctx.readClosed(actionID);

  expect(closed).toStrictEqual({ shortID: question.shortID });
});
