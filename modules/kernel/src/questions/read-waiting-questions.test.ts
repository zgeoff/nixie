import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { NeedsUserError } from '../authoring/needs-user-error.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { buildTestCourier } from '../sends/test-utils/build-test-courier.ts';
import type { Mailbox } from '../sends/test-utils/build-test-courier.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { IDSource, KernelPorts } from '../types.ts';

async function setupTest(ids: IDSource = createTestIDs()) {
  const mailbox: Mailbox = {
    deliver: () => Promise.resolve('msg-1'),
    look: () => Promise.resolve({ kind: 'unknown' }),
    file: () => Promise.resolve(),
    requests: [],
    looks: [],
  };

  const ports = createKernelPorts();
  const rule = { asks: false };

  const testHost = await startTestHost({
    features: [buildTestCourier(mailbox)],
    ports,
    ids,
    policy: (_wired, input) =>
      Promise.resolve({
        kind:
          rule.asks && input.operation === 'courier.mail' && input.check.kind === 'new'
            ? 'ask'
            : 'allow',
        reason: { text: 'mail asks', credits: [], detail: { answerTakes: 'recent' } },
        expiresAtMs: input.atMs + 60_000,
      }),
  });

  const you = testHost.capability();

  const readWaiting = (withdrawnBy?: Parameters<KernelPorts['readWaitingQuestions']>[1]) =>
    testHost.host.readPorts((wired) => ports.readWaitingQuestions(wired, withdrawnBy));

  return {
    ...testHost,
    mailbox,
    rule,
    you,
    readWaiting,
    mail: (noteID = 'run-1') =>
      testHost
        .capability(['courier.mail'], { cause: [{ type: 'courier.note', id: noteID }] })
        .act('courier.mail', { to: 'fern@example.test' }),

    // Lets the clock pass until an attempt raised a card.
    waitForCard: () =>
      waitFor(async () => {
        testHost.clock.advance(300_000);

        const waiting = await readWaiting();

        expect(waiting).toHaveLength(1);
      }),
  };
}

test('it gives a held action with the detail of its ruling, and when it was seen and put off until', async () => {
  const ctx = await setupTest();

  ctx.rule.asks = true;

  const asked = await ctx.mail();

  invariant(asked.kind === 'asked', asked.kind);

  const before = await ctx.readWaiting();

  await ctx.you.act('kernel.mark-seen', { questionID: asked.questionID });

  await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'later',
    seenDescriptionVersion: null,
    laterUntilMs: 30_000,
  });

  const after = await ctx.readWaiting();

  const question = {
    questionID: asked.questionID,
    shortID: asked.shortID,
    actionID: asked.actionID,
    operation: 'courier.mail',
    actorID: 'owner',
    cause: [{ type: 'courier.note', id: 'run-1' }],
    why: 'ruling' as const,
    sentence: 'Mail fern@example.test',
    detail: { answerTakes: 'recent' },
    raisedAtMs: 0,
    seenAtMs: null,
    laterUntilMs: null,
    expiresAtMs: 60_000,
  };

  expect({ before, after }).toStrictEqual({
    before: [question],
    after: [{ ...question, seenAtMs: 0, laterUntilMs: 30_000, expiresAtMs: expect.any(Number) }],
  });
});

test.each([
  [
    'send',
    new NeedsUserError('mail.test asks for a code', { changed: 'nothing' }),
    'mail.test asks for a code',
  ],
  ['unknown-send', new Error('socket hang up'), expect.any(String)],
] as const)(
  'it gives a question that an attempt raised as %s, with no detail',
  async (why, error, sentence) => {
    const ctx = await setupTest();

    ctx.mailbox.deliver = () => Promise.reject(error);

    await ctx.mail();
    await ctx.waitForCard();

    const [waiting] = await ctx.readWaiting();

    expect(waiting).toStrictEqual({
      questionID: expect.any(String),
      shortID: expect.any(String),
      actionID: expect.any(String),
      operation: 'courier.mail',
      actorID: 'owner',
      cause: [{ type: 'courier.note', id: 'run-1' }],
      why,
      sentence,
      detail: null,
      raisedAtMs: expect.any(Number),
      seenAtMs: null,
      laterUntilMs: null,
      expiresAtMs: null,
    });
  },
);

test('it keeps an uncertain send open when its actor tries to withdraw it', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = () => Promise.reject(new Error('connection dropped'));

  await ctx.mail();
  await ctx.waitForCard();

  const waiting = await ctx.readWaiting();

  const [question] = waiting;

  invariant(question?.why === 'unknown-send', 'the send outcome is unknown');

  const withdrawn = await ctx.you.act('kernel.withdraw', { proposalID: question.shortID });

  expect({ withdrawn, waiting: await ctx.readWaiting() }).toStrictEqual({
    withdrawn: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        code: 'not-withdrawable',
        message: 'Ask the user to answer whether the send happened on its card.',
      },
      sentence: 'Ask the user to answer whether the send happened on its card.',
    },
    waiting,
  });
});

test('it leaves out a question once it is answered', async () => {
  const ctx = await setupTest();

  ctx.rule.asks = true;

  const asked = await ctx.mail();

  invariant(asked.kind === 'asked', asked.kind);

  await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const waiting = await ctx.readWaiting();

  expect(waiting).toStrictEqual([]);
});

test('it leaves uncertain sends out of the withdrawal preview even when the cause matches', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = () => Promise.reject(new Error('socket hang up'));

  await ctx.mail();
  await ctx.waitForCard();

  const preview = await ctx.readWaiting({
    stop: { type: 'courier.note', id: 'run-1' },
    change: { type: 'courier.account', id: 'acc-1' },
  });

  expect(preview).toStrictEqual([]);
});

test('it gives questions raised in the same millisecond in the order they were raised', async () => {
  const ids = createTestIDs();

  // Each ID sorts before the one drawn before it.
  const ctx = await setupTest({
    ...ids,
    uuid: () =>
      ids.uuid().replace(/.{12}$/u, (end) => {
        const left = 0xff_ff_ff_ff_ff_ff - Number.parseInt(end, 16);

        return left.toString(16).padStart(12, '0');
      }),
  });

  ctx.rule.asks = true;

  const first = await ctx.mail();
  const second = await ctx.mail('run-2');
  const waiting = await ctx.readWaiting();

  invariant(first.kind === 'asked' && second.kind === 'asked', 'both mails ask');

  expect(waiting.map((question) => question.actionID)).toStrictEqual([
    first.actionID,
    second.actionID,
  ]);
});

test('it gives a question the user put off with the time it returns, and still once that passed with no event', async () => {
  const ctx = await setupTest();

  ctx.rule.asks = true;

  const asked = await ctx.mail();

  invariant(asked.kind === 'asked', asked.kind);

  await ctx.you.act('kernel.answer', {
    questionID: asked.questionID,
    choice: 'later',
    seenDescriptionVersion: null,
    laterUntilMs: 30_000,
  });

  ctx.clock.advance(30_001);

  const waiting = await ctx.readWaiting();

  const nowMs = ctx.clock.now();

  expect(
    waiting.map((question) => ({
      id: question.questionID,
      isBack: question.laterUntilMs !== null && question.laterUntilMs < nowMs,
    })),
  ).toStrictEqual([{ id: asked.questionID, isBack: true }]);
});
