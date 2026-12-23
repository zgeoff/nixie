import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { NeedsUserError } from '../authoring/needs-user-error.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { buildTestCourier } from '../sends/test-utils/build-test-courier.ts';
import type { Mailbox } from '../sends/test-utils/build-test-courier.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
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
  const readWaiting = () => testHost.host.readPorts((wired) => ports.readWaitingQuestions(wired));

  return {
    ...testHost,
    mailbox,
    rule,
    you,
    readWaiting,
    mail: () =>
      testHost
        .capability(['courier.mail'], { cause: [{ type: 'courier.note', id: 'run-1' }] })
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
  ['send', new NeedsUserError('mail.test asks for a code')],
  ['unknown-send', new Error('socket hang up')],
] as const)(
  'it gives a question that an attempt raised as %s, with no detail',
  async (why, error) => {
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
      detail: null,
      raisedAtMs: expect.any(Number),
      seenAtMs: null,
      laterUntilMs: null,
      expiresAtMs: null,
    });
  },
);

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
