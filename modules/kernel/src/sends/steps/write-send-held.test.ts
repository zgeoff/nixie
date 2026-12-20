import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { NeedsUserError } from '../../authoring/needs-user-error.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { QuestionID, Ruling } from '../../types.ts';
import { buildTestCourier } from '../test-utils/build-test-courier.ts';
import type { CourierRequest, Mailbox } from '../test-utils/build-test-courier.ts';

interface AttemptAsk {
  readonly id: QuestionID;
  readonly version: string;
}

async function setupTest() {
  const mailbox: Mailbox = {
    deliver: () => Promise.reject(new Error('the test set no answer')),
    look: () => Promise.resolve({ kind: 'missing' }),
    file: () => Promise.resolve(),
    requests: [],
    looks: [],
  };

  // Whether a rule asks before each attempt. As the rules' consent does, an attempt the user
  // approved goes without asking again.
  const rule = { asksBeforeAttempt: false, asksBeforeNew: false };
  const courier = buildTestCourier(mailbox);

  const testHost = await startTestHost({
    features: [courier],
    scrubText: (text) => text.replaceAll('hose-key-77', '[cut]'),
    policy: (_wired, input) => {
      const asksAttempt =
        rule.asksBeforeAttempt &&
        input.check.kind === 'attempt' &&
        input.check.answeredAtMs === null;

      const asksNew =
        rule.asksBeforeNew && input.check.kind === 'new' && input.operation === 'courier.mail';

      const asks = asksAttempt || asksNew;

      const ruling: Ruling = asks
        ? { kind: 'ask', reason: { text: 'a rule asks before each mail', credits: [] } }
        : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const owner = testHost.capability();

  const readOpenQuestions = async () => {
    const listed = await owner.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    return listed.value;
  };

  // Waits for the one open question, which an attempt raised.
  const readNextAsk = () =>
    waitFor(async () => {
      const [question, ...others] = await readOpenQuestions();

      expect(others).toStrictEqual([]);

      invariant(question?.description.kind === 'drawn', 'an attempt asked a readable question');

      return { id: question.id, version: question.description.version, question };
    });

  return {
    ...testHost,
    mailbox,
    rule,
    owner,
    buildCourier: () => buildTestCourier(mailbox),
    you: testHost.capability(['courier.mail', 'kernel.forget']),
    inRun: (runID: string) =>
      testHost.capability(['courier.mail'], { cause: [{ type: 'courier.note', id: runID }] }),
    changeAccount: () =>
      testHost.write(courier, (tx) =>
        tx.withdrawQuestions({ type: 'courier.account', id: 'acc-1' }),
      ),
    stopRun: (runID: string) =>
      testHost.write(courier, (tx) => tx.stopCause({ type: 'courier.note', id: runID })),

    // The service turns the mail down with a refusal that could clear, so nothing went out.
    refuseBusy: () => Promise.reject(new SendRefusedError('mail.test is busy', { canClear: true })),

    // The service wants a code before it takes the mail, and says where to put it.
    askForCode: () =>
      Promise.reject(
        new NeedsUserError('mail.test asks: What is the sign-in code?', {
          fields: [{ label: 'Code', edit: { path: ['code'], kind: 'text' } }],
        }),
      ),
    hangUntilCut: (request: CourierRequest) =>
      new Promise<string>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new Error('cut off'));
        });
      }),
    readOpenQuestions,
    readNextAsk,
    answer: (ask: AttemptAsk, choice: string, code?: string) =>
      owner.act('kernel.answer', {
        questionID: ask.id,
        choice,
        seenDescriptionVersion: ask.version,
        ...(code === undefined ? {} : { edits: [{ path: ['code'], value: code }] }),
      }),
    readSend: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
      ),
  };
}

test('it tells of an approved mail once, when the mail went out', async () => {
  const ctx = await setupTest();

  const reply = Promise.withResolvers<string>();

  ctx.rule.asksBeforeNew = true;
  ctx.mailbox.deliver = () => reply.promise;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const ask = await ctx.readNextAsk();

  await ctx.answer(ask, 'approve');
  await ctx.runWorker('kernel.due');

  reply.resolve('msg-1');

  await waitFor(async () => {
    const send = await ctx.readSend();

    expect(send.state).toBe('done');
  });

  await ctx.runWorker('kernel.due');

  expect(ctx.notices.map((notice) => notice.result.kind)).toStrictEqual(['done']);
});

test("it shows you the service's question with the fields it asks you to fill in", async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const ask = await ctx.readNextAsk();

  expect({
    description: ask.question.description,
    choices: ask.question.choices.map((choice) => choice.choice),
  }).toStrictEqual({
    description: {
      kind: 'drawn',
      value: {
        sentence: 'mail.test asks: What is the sign-in code?',
        fields: [{ label: 'Code', edit: { path: ['code'], kind: 'text' } }],
      },
      version: expect.any(String),
    },
    choices: ['approve', 'reject'],
  });
});

test("it scrubs the service's question before you see it", async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = () =>
    Promise.reject(new NeedsUserError('mail.test asks you to confirm hose-key-77'));

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const ask = await ctx.readNextAsk();

  expect(ask.question.description).toMatchObject({
    value: { sentence: 'mail.test asks you to confirm [cut]' },
  });
});

test('it hands what you filled in to the next attempt, after a restart too', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const ask = await ctx.readNextAsk();

  ctx.mailbox.deliver = ctx.hangUntilCut;

  await ctx.answer(ask, 'approve', '4521');

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(2);
  });

  ctx.mailbox.deliver = () => Promise.resolve('msg-1');

  const restarted = await ctx.restart([ctx.buildCourier()]);

  restarted.clock.advance(300_000);

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(3);
  });

  expect(ctx.mailbox.requests.map((request) => request.given)).toStrictEqual([
    null,
    { code: '4521' },
    { code: '4521' },
  ]);
});

test('it erases what you filled in when the action is forgotten', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  const mailed = await ctx.you.act('courier.mail', { to: 'fern@example.test' });
  const ask = await ctx.readNextAsk();

  invariant(mailed.kind === 'sending', `the mail ended ${mailed.kind}`);

  ctx.mailbox.deliver = ctx.hangUntilCut;

  await ctx.answer(ask, 'approve', '4521');
  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: mailed.actionID } });

  const answered = await ctx.readKindPayloads('kernel.send-answered');

  expect(answered).toStrictEqual([{ kind: 'erased', erasedAtMs: 0 }]);
});

test('it keeps asking you, and never fails the mail, when the service asks five times in a row', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  for (const code of ['1', '2', '3', '4', '5']) {
    const ask = await ctx.readNextAsk();

    await ctx.answer(ask, 'approve', code);
  }

  await ctx.readNextAsk();

  const send = await ctx.readSend();

  expect({
    requests: ctx.mailbox.requests.length,
    state: send.state,
    notices: ctx.notices,
  }).toStrictEqual({ requests: 6, state: 'waiting-answer', notices: [] });
});

test('it calls the mail off, and sends nothing more, when you reject what the service asks', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const ask = await ctx.readNextAsk();
  const answered = await ctx.answer(ask, 'reject');
  const send = await ctx.readSend();

  expect({ requests: ctx.mailbox.requests.length, state: send.state, answered }).toMatchObject({
    requests: 1,
    state: 'abandoned',
    answered: {
      kind: 'done',
      value: {
        kind: 'answered',
        result: { kind: 'sent', outcome: { kind: 'abandoned', by: 'owner' } },
      },
    },
  });
});

test("it asks you a rule's question after you answer the service, and keeps your answer for the attempt", async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const serviceAsk = await ctx.readNextAsk();

  ctx.rule.asksBeforeAttempt = true;
  ctx.mailbox.deliver = () => Promise.resolve('msg-1');

  await ctx.answer(serviceAsk, 'approve', '4521');

  const ruleAsk = await ctx.readNextAsk();

  const requestsBeforeApproval = ctx.mailbox.requests.length;

  await ctx.answer(ruleAsk, 'approve');

  await waitFor(() => {
    expect(ctx.mailbox.requests).toHaveLength(2);
  });

  expect({
    reason: ruleAsk.question.reason,
    requestsBeforeApproval,
    given: ctx.mailbox.requests.map((request) => request.given),
  }).toStrictEqual({
    reason: {
      kind: 'ruling',
      reason: { text: 'a rule asks before each mail', credits: [] },
      sendID: expect.any(String),
    },
    requestsBeforeApproval: 1,
    given: [null, { code: '4521' }],
  });
});

test("it calls the mail off as a stop, and sends nothing, when a change withdraws a rule's question before the attempt", async () => {
  const ctx = await setupTest();

  ctx.rule.asksBeforeAttempt = true;
  ctx.mailbox.deliver = () => Promise.resolve('msg-1');

  const mailed = await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await ctx.readNextAsk();

  invariant(mailed.kind === 'sending', `the mail ended ${mailed.kind}`);

  await ctx.changeAccount();
  await ctx.runWorker('kernel.due');

  const send = await ctx.readSend();

  expect({
    requests: ctx.mailbox.requests.length,
    state: send.state,
    notices: ctx.notices,
  }).toStrictEqual({
    requests: 0,
    state: 'abandoned',
    notices: [
      {
        actionID: mailed.actionID,
        operation: 'courier.mail',
        cause: [],
        result: {
          kind: 'sent',
          actionID: mailed.actionID,
          outcome: { kind: 'abandoned', by: 'stop' },
          sources: [],
        },
        hasSend: true,
      },
    ],
  });
});

test('it keeps the mail unknown, and asks again whether it went out, when a forget withdrew the question', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = (request) =>
    request.attempt === 1 ? Promise.reject(new Error('socket hang up')) : ctx.refuseBusy();

  const mailed = await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  invariant(mailed.kind === 'sending', `the mail ended ${mailed.kind}`);

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    await ctx.runWorker('kernel.due');

    const asked = await ctx.readOpenQuestions();

    expect(asked.map((question) => question.reason.kind)).toStrictEqual(['unknown-send']);
  });

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: mailed.actionID } });

  const reasked = await ctx.readOpenQuestions();

  await ctx.you.act('kernel.forget', { subject: { type: 'courier.note', id: 'run-9' } });

  const questions = await ctx.readOpenQuestions();
  const send = await ctx.readSend();

  expect(questions.map((question) => question.id)).toStrictEqual(
    reasked.map((question) => question.id),
  );

  expect({
    state: send.state,
    questions: questions.map((question) => [question.reason.kind, question.description.kind]),
  }).toStrictEqual({ state: 'unknown', questions: [['unknown-send', 'failed']] });
});

test('it asks whether the mail went out, and never says nothing went out, when an earlier attempt may have gone out before five refusals', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = (request) =>
    request.attempt === 1 ? Promise.reject(new Error('socket hang up')) : ctx.refuseBusy();

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    await ctx.runWorker('kernel.due');

    const waiting = await ctx.readSend();

    expect({ requests: ctx.mailbox.requests.length, state: waiting.state }).toStrictEqual({
      requests: 5,
      state: 'unknown',
    });
  });

  const questions = await ctx.readOpenQuestions();

  expect(questions.map((question) => question.reason.kind)).toStrictEqual(['unknown-send']);
});

test('it calls the mail off, and never reads it as unknown, when its run stops while you decide after five refusals', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.refuseBusy;

  const mailed = await ctx.inRun('run-7').act('courier.mail', { to: 'fern@example.test' });

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    await ctx.runWorker('kernel.due');

    const waiting = await ctx.readSend();

    expect(waiting.state).toBe('waiting-answer');
  });

  await ctx.stopRun('run-7');
  await ctx.runWorker('kernel.due');

  const send = await ctx.readSend();

  expect({
    mailed: mailed.kind,
    requests: ctx.mailbox.requests.length,
    state: send.state,
    outcomes: ctx.notices.map((notice) => notice.result),
  }).toMatchObject({
    mailed: 'sending',
    requests: 5,
    state: 'abandoned',
    outcomes: [{ kind: 'sent', outcome: { kind: 'abandoned', by: 'stop' } }],
  });
});

test('it sends again under the same key when you try again after five refusals', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.refuseBusy;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    await ctx.runWorker('kernel.due');

    const waiting = await ctx.readSend();

    expect(waiting.state).toBe('waiting-answer');
  });

  const ask = await ctx.readNextAsk();

  ctx.mailbox.deliver = () => Promise.resolve('message-1');

  await ctx.answer(ask, 'retry');
  await ctx.runWorker('kernel.due');

  const keys = ctx.mailbox.requests.map((request) => request.key);

  expect({ count: keys.length, isSameKey: keys[5] === keys[0] }).toStrictEqual({
    count: 6,
    isSameKey: true,
  });
});

test('it counts only the refusals, never the questions the service asked you, in the number it shows', async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  await ctx.you.act('courier.mail', { to: 'fern@example.test' });

  const asked = await ctx.readNextAsk();

  ctx.mailbox.deliver = ctx.refuseBusy;

  await ctx.answer(asked, 'approve', '1234');

  await waitFor(async () => {
    ctx.clock.advance(1_800_000);

    await ctx.runWorker('kernel.due');

    const waiting = await ctx.readSend();

    expect(waiting.held_by).toBe('refusals');
  });

  const refused = await ctx.readNextAsk();
  const send = await ctx.readSend();

  expect({ attempts: send.attempts, reason: refused.question.reason }).toMatchObject({
    attempts: 6,
    reason: { kind: 'refused-send', refusals: 5, refusal: 'mail.test is busy' },
  });
});

test("it calls the mail off as a stop, and sends nothing more, when a newer mail's question replaces the service's question", async () => {
  const ctx = await setupTest();

  ctx.mailbox.deliver = ctx.askForCode;

  const mailed = await ctx.inRun('run-3').act('courier.mail', { to: 'fern@example.test' });

  await ctx.readNextAsk();

  invariant(mailed.kind === 'sending', `the mail ended ${mailed.kind}`);

  ctx.rule.asksBeforeNew = true;

  await ctx.inRun('run-3').act('courier.mail', { to: 'fern@example.test' });
  await ctx.runWorker('kernel.due');

  const send = await ctx.readSend();

  expect({
    requests: ctx.mailbox.requests.length,
    state: send.state,
    notices: ctx.notices,
  }).toStrictEqual({
    requests: 1,
    state: 'abandoned',
    notices: [
      {
        actionID: mailed.actionID,
        operation: 'courier.mail',
        cause: [{ type: 'courier.note', id: 'run-3' }],
        result: {
          kind: 'sent',
          actionID: mailed.actionID,
          outcome: { kind: 'abandoned', by: 'stop' },
          sources: [],
        },
        hasSend: true,
      },
    ],
  });
});
