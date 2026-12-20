import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { SubjectRef } from '../core-tier/types.ts';
import type { Answer, ChoiceSpec, QuestionReason } from '../types.ts';
import type { ExpiryDraft } from './decisions/pick-expiry.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { createQuestionsTestKernel } from './test-utils/create-questions-test-kernel.ts';

interface AskedActionDraft {
  readonly operation: string;
  readonly input: unknown;
  readonly cause: readonly SubjectRef[];
  readonly expiry?: ExpiryDraft;
  readonly describe?: 'failed';
  readonly reason?: QuestionReason;
  readonly choices?: readonly ChoiceSpec<string>[];
}

async function setupTest() {
  const kernel = await createQuestionsTestKernel(1_000_000);

  const reminderInput = z.object({ text: z.string(), dueAtMs: z.number() });

  kernel.actions.define('reminders.set', {
    input: reminderInput,
    describe: (input) => {
      const reminder = reminderInput.parse(input);

      return {
        sentence: `Remind you: "${reminder.text}"`,
        fields: [{ label: 'Text', value: reminder.text, edit: { path: ['text'], kind: 'text' } }],
      };
    },
  });

  return {
    kernel,
    seed: {
      askedAction: async (draft: AskedActionDraft) => {
        const actionID = await kernel.write((ktx) =>
          kernel.actions.insert(ktx, {
            operation: draft.operation,
            actor: { id: 'assistant', label: 'Assistant' },
            cause: draft.cause,
            input: draft.input,
          }),
        );

        const description =
          draft.describe === 'failed'
            ? ({ kind: 'failed' } as const)
            : kernel.actions.draw(draft.operation, draft.input);

        const raised = await kernel.write((ktx) =>
          kernel.questions.raise(ktx, {
            actionID,
            reason: draft.reason ?? {
              kind: 'ruling',
              reason: { text: 'ask before reminding', credits: [] },
              sendID: null,
            },
            choices: draft.choices ?? [
              { choice: 'approve', label: 'Approve', takesEdits: true },
              { choice: 'reject', label: 'Reject' },
            ],
            description,
            expiry: draft.expiry ?? { operationAtMs: null, policyAtMs: null },
          }),
        );

        await kernel.actions.setResult(actionID, {
          kind: 'asked',
          actionID,
          questionID: raised.questionID,
          shortID: raised.shortID,
        });

        return { actionID, ...raised };
      },
    },
    answer: (actorID: string, answer: Answer) =>
      kernel.questions.answer({ actor: { id: actorID, label: actorID }, presence: null }, answer),
    readQuestion: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      return questions.find((question) => question.id === questionID);
    },
    readState: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      return questions.find((question) => question.id === questionID)?.state;
    },
    readVersion: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      const description = questions.find((question) => question.id === questionID)?.description;

      return description?.kind === 'drawn' ? description.version : null;
    },
    readDescription: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      return questions.find((question) => question.id === questionID)?.description;
    },
    readResultKind: async (actionID: Parameters<typeof kernel.actions.readResult>[0]) => {
      const result = await kernel.actions.readResult(actionID);

      return result.kind;
    },
    countKinds: async (kind: string) => {
      const events = await kernel.readEvents();

      return events.filter((event) => event.kind === kind).length;
    },
    readKinds: async () => {
      const events = await kernel.readEvents();

      return events.map((event) => event.kind);
    },
  };
}

test('#raise records an open question with its description, choices and the earlier expiry', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'water the ferns', dueAtMs: 5_000_000 },
    cause: [{ type: 'agent.thread', id: 'thread-1' }],
    expiry: { operationAtMs: 5_000_000, policyAtMs: 2_000_000 },
  });

  const question = await ctx.readQuestion(asked.questionID);

  expect(question).toStrictEqual({
    id: asked.questionID,
    shortID: expect.stringMatching(/^qst_/u),
    actionID: asked.actionID,
    operation: 'reminders.set',
    actorID: 'assistant',
    cause: [{ type: 'agent.thread', id: 'thread-1' }],
    reason: { kind: 'ruling', reason: { text: 'ask before reminding', credits: [] }, sendID: null },
    choices: [
      { choice: 'approve', label: 'Approve', takesEdits: true },
      { choice: 'reject', label: 'Reject' },
    ],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Remind you: "water the ferns"',
        fields: [
          { label: 'Text', value: 'water the ferns', edit: { path: ['text'], kind: 'text' } },
        ],
      },
      version: expect.any(String),
    },
    raisedAtMs: 1_000_000,
    expiry: { atMs: 2_000_000, source: 'policy' },
    laterUntilMs: null,
    state: { kind: 'open' },
  });
});

test('#answer approves a held action once, running it with the answer recorded against the approver', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'feed the cat', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  expect(result).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: asked.actionID,
      value: { ran: { text: 'feed the cat', dueAtMs: 9_000_000 }, by: 'owner' },
    },
  });

  const state = await ctx.readState(asked.questionID);

  expect(state).toStrictEqual({
    kind: 'answered',
    byActorID: 'owner',
    choice: 'approve',
    atMs: 1_000_000,
    presence: null,
  });
});

test('#answer lets exactly one of two concurrent approvals run the action', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'call the vet', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const results = await Promise.all([
    ctx.answer('owner', {
      questionID: asked.questionID,
      choice: 'approve',
      seenDescriptionVersion: version,
    }),
    ctx.answer('owner-phone', {
      questionID: asked.questionID,
      choice: 'approve',
      seenDescriptionVersion: version,
    }),
  ]);

  expect({
    kinds: results.map((result) => result.kind).toSorted(),
    runs: await ctx.kernel.actions.readRuns(asked.actionID),
  }).toStrictEqual({
    kinds: ['answered', 'closed'],
    runs: 1,
  });
});

test('#answer lets a rejection that lands while an approval prepares win', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'book the dentist', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const preparing = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();

  ctx.kernel.actions.setPrepare(async () => {
    preparing.resolve(undefined);

    await release.promise;
  });

  const approval = ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  await preparing.promise;

  const rejection = await ctx.answer('owner-phone', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  release.resolve(undefined);

  expect({
    rejection,
    approval: await approval,
    runs: await ctx.kernel.actions.readRuns(asked.actionID),
  }).toStrictEqual({
    rejection: {
      kind: 'answered',
      result: { kind: 'rejected', actionID: asked.actionID, byActorID: 'owner-phone' },
    },
    approval: {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'owner-phone',
        choice: 'reject',
        atMs: 1_000_000,
        presence: null,
      },
      result: { kind: 'rejected', actionID: asked.actionID, byActorID: 'owner-phone' },
    },
    runs: 0,
  });
});

test('#answer approves a question raised before a restart once', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'renew the passport', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const restarted = ctx.kernel.restart();

  const approve = {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  };

  const answerer = { actor: { id: 'owner', label: 'owner' }, presence: null };

  await restarted.questions.answer(answerer, approve);

  const second = await restarted.questions.answer(answerer, approve);
  const runs = await ctx.kernel.actions.readRuns(asked.actionID);

  expect({ second, runs }).toStrictEqual({
    second: {
      kind: 'closed',
      state: {
        kind: 'answered',
        byActorID: 'owner',
        choice: 'approve',
        atMs: 1_000_000,
        presence: null,
      },
      result: {
        kind: 'done',
        actionID: asked.actionID,
        value: { ran: { text: 'renew the passport', dueAtMs: 9_000_000 }, by: 'owner' },
      },
    },
    runs: 1,
  });
});

test('#answer reports not-run and keeps the question open when prepare throws', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'sort the post', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  ctx.kernel.actions.setPrepare(() => {
    throw new Error('the sandbox is down');
  });

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  expect(result).toStrictEqual({
    kind: 'not-run',
    result: { kind: 'failed', actionID: asked.actionID, reason: 'the sandbox is down' },
  });

  const state = await ctx.readState(asked.questionID);

  expect(state).toStrictEqual({ kind: 'open' });
});

test('#answer rejects a held action without running it, settles it as rejected and queues one late notice', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'wash the car', dueAtMs: 9_000_000 },
    cause: [],
  });

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  expect({
    result,
    runs: await ctx.kernel.actions.readRuns(asked.actionID),
    events: await ctx.readKinds(),
  }).toStrictEqual({
    result: {
      kind: 'answered',
      result: { kind: 'rejected', actionID: asked.actionID, byActorID: 'owner' },
    },
    runs: 0,
    events: ['kernel.question-raised', 'kernel.question-answered', 'kernel.notice-queued'],
  });
});

test('#answer answers closed with the action result to a second answer of a settled question', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'pay the rent', dueAtMs: 9_000_000 },
    cause: [],
  });

  await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const second = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  expect(second).toStrictEqual({
    kind: 'closed',
    state: {
      kind: 'answered',
      byActorID: 'owner',
      choice: 'reject',
      atMs: 1_000_000,
      presence: null,
    },
    result: { kind: 'rejected', actionID: asked.actionID, byActorID: 'owner' },
  });
});

test('#answer returns stale with the current description when it changed since the answerer saw it', async () => {
  const ctx = await setupTest();

  let city = 'Hobart';

  ctx.kernel.actions.define('weather.watch', {
    input: z.object({ days: z.number() }),
    describe: () => ({ sentence: `Watch the weather in ${city}`, fields: [] }),
  });

  const asked = await ctx.seed.askedAction({
    operation: 'weather.watch',
    input: { days: 3 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  city = 'Perth';

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  expect(result).toStrictEqual({
    kind: 'stale',
    current: { sentence: 'Watch the weather in Perth', fields: [] },
  });

  const state = await ctx.readState(asked.questionID);

  expect(state).toStrictEqual({ kind: 'open' });
});

test('#answer approves with the version read again after a stale reply', async () => {
  const ctx = await setupTest();

  let city = 'Hobart';

  ctx.kernel.actions.define('weather.watch', {
    input: z.object({ days: z.number() }),
    describe: () => ({ sentence: `Watch the weather in ${city}`, fields: [] }),
  });

  const asked = await ctx.seed.askedAction({
    operation: 'weather.watch',
    input: { days: 3 },
    cause: [],
  });

  const first = await ctx.readVersion(asked.questionID);

  city = 'Perth';

  await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: first,
  });

  const second = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: second,
  });

  expect(result).toStrictEqual({
    kind: 'answered',
    result: { kind: 'done', actionID: asked.actionID, value: { ran: { days: 3 }, by: 'owner' } },
  });
});

test('#answer refuses an approval of a send whose description failed to draw, and tells sends nothing', async () => {
  const ctx = await setupTest();

  ctx.kernel.actions.define('mail.send', {
    input: z.object({ to: z.string() }),
    describe: () => {
      throw new Error('the address book is unreadable');
    },
  });

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-7');

  const asked = await ctx.seed.askedAction({
    operation: 'mail.send',
    input: { to: 'someone' },
    cause: [],
    reason: { kind: 'ruling', reason: { text: 'ask before each send', credits: [] }, sendID },
    choices: [
      { choice: 'approve', label: 'Approve' },
      { choice: 'reject', label: 'Reject' },
    ],
    describe: 'failed',
  });

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect({ result, calls: ctx.kernel.sendsCalls }).toStrictEqual({
    result: {
      kind: 'invalid-edit',
      issues: [
        {
          path: ['choice'],
          message: 'the action can no longer be described, so it can only be rejected or dropped',
        },
      ],
    },
    calls: [],
  });
});

test('#answer runs an approval with an edit at an editable field and keeps the stored input', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'buy milk', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['text'], value: 'buy oat milk' }],
  });

  expect(result).toStrictEqual({
    kind: 'answered',
    result: {
      kind: 'done',
      actionID: asked.actionID,
      value: { ran: { text: 'buy oat milk', dueAtMs: 9_000_000 }, by: 'owner' },
    },
  });

  const description = await ctx.readDescription(asked.questionID);

  expect(description).toMatchObject({
    value: { sentence: 'Remind you: "buy milk"' },
  });
});

test('#answer records the edited input on the answer and keeps the held input as asked', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'buy milk', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['text'], value: 'buy oat milk' }],
  });

  const events = await ctx.kernel.readEvents();

  const answered = events.find((event) => event.kind === 'kernel.question-answered');

  invariant(answered !== undefined, 'the answer was recorded');

  const payload = await ctx.kernel.readPayload(answered.eventID);
  const held = await ctx.kernel.actions.readHeldInput(asked.actionID);

  expect({ payload, held }).toStrictEqual({
    payload: {
      kind: 'present',
      payload: { inputJSON: JSON.stringify({ text: 'buy oat milk', dueAtMs: 9_000_000 }) },
    },
    held: { text: 'buy milk', dueAtMs: 9_000_000 },
  });
});

test.each([
  {
    name: 'a field the description does not mark editable',
    edits: [{ path: ['dueAtMs'], value: 1 }],
    issues: [{ path: ['dueAtMs'], message: 'this field can not be edited' }],
  },
  {
    name: 'a value the operation schema refuses',
    edits: [{ path: ['text'], value: 42 }],
    issues: [{ path: ['text'], message: expect.any(String) }],
  },
])('#answer refuses an edit of $name and keeps the question open', async (row) => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'post the letter', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: row.edits,
  });

  expect(result).toStrictEqual({ kind: 'invalid-edit', issues: row.issues });

  const state = await ctx.readState(asked.questionID);

  expect(state).toStrictEqual({ kind: 'open' });
});

test('#answer offers only rejection for a question whose description failed to draw', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'tidy the shed', dueAtMs: 9_000_000 },
    cause: [],
    describe: 'failed',
    choices: [{ choice: 'reject', label: 'Reject' }],
  });

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect(result).toStrictEqual({
    kind: 'invalid-edit',
    issues: [{ path: ['choice'], message: 'choose one of: reject' }],
  });
});

test('#answer returns unknown for a question ID nobody raised', async () => {
  const ctx = await setupTest();

  const questionID = QUESTION_SCHEMAS.questionID.parse('question-nobody-raised');

  const result = await ctx.answer('owner', {
    questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect(result).toStrictEqual({ kind: 'unknown', questionID });
});

test.each([
  {
    choice: 'retry',
    hook: 'onUnknownAnswered',
    detail: { choice: 'retry', by: { id: 'owner', label: 'owner' }, atMs: 1_000_000 },
  },
  {
    choice: 'happened',
    hook: 'onUnknownAnswered',
    detail: { choice: 'happened', by: { id: 'owner', label: 'owner' }, atMs: 1_000_000 },
  },
  {
    choice: 'drop',
    hook: 'onUnknownAnswered',
    detail: { choice: 'drop', by: { id: 'owner', label: 'owner' }, atMs: 1_000_000 },
  },
] as const)('#answer hands a $choice answer of an unknown send to sends', async (row) => {
  const ctx = await setupTest();

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-1');

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'ping the plumber', dueAtMs: 9_000_000 },
    cause: [],
    reason: { kind: 'unknown-send', sendID, attempts: 3 },
    choices: [
      { choice: 'retry', label: 'Try again' },
      { choice: 'happened', label: 'It happened' },
      { choice: 'drop', label: 'Drop it' },
    ],
  });

  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: row.choice,
    seenDescriptionVersion: version,
  });

  expect(ctx.kernel.sendsCalls).toStrictEqual([
    { hook: row.hook, sendID: 'send-1', detail: row.detail },
  ]);
});

test.each(['retry', 'drop'] as const)(
  "#answer hands a %s answer of a refused send to sends, with the service's sealed reason",
  async (choice) => {
    const ctx = await setupTest();

    const sendID = QUESTION_SCHEMAS.sendID.parse('send-3');

    const asked = await ctx.seed.askedAction({
      operation: 'reminders.set',
      input: { text: 'book the plumber', dueAtMs: 9_000_000 },
      cause: [],
      reason: { kind: 'refused-send', sendID, refusals: 5, refusal: 'the diary is full' },
      choices: [
        { choice: 'retry', label: 'Try again' },
        { choice: 'drop', label: 'Drop it' },
      ],
    });

    const version = await ctx.readVersion(asked.questionID);

    await ctx.answer('owner', {
      questionID: asked.questionID,
      choice,
      seenDescriptionVersion: version,
    });

    expect(ctx.kernel.sendsCalls).toStrictEqual([
      {
        hook: 'onRefusedAnswered',
        sendID: 'send-3',
        detail: { choice, refusal: 'the diary is full' },
      },
    ]);
  },
);

test("#read gives a refused send's reason from its sealed event, and keeps it out of the question rows", async () => {
  const ctx = await setupTest();

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-4');

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'book the plumber', dueAtMs: 9_000_000 },
    cause: [],
    reason: { kind: 'refused-send', sendID, refusals: 5, refusal: 'the diary is full' },
    choices: [
      { choice: 'retry', label: 'Try again' },
      { choice: 'drop', label: 'Drop it' },
    ],
  });

  const question = await ctx.readQuestion(asked.questionID);
  const tables = await ctx.kernel.readTables();

  expect({
    reason: question?.reason,
    clear: JSON.stringify(tables.questions).includes('the diary is full'),
  }).toStrictEqual({
    reason: { kind: 'refused-send', sendID, refusals: 5, refusal: 'the diary is full' },
    clear: false,
  });
});

test.each(['approve', 'reject'] as const)(
  '#answer hands an attempt %s to sends without settling the action',
  async (choice) => {
    const ctx = await setupTest();

    const sendID = QUESTION_SCHEMAS.sendID.parse('send-2');

    const asked = await ctx.seed.askedAction({
      operation: 'reminders.set',
      input: { text: 'text the builder', dueAtMs: 9_000_000 },
      cause: [],
      reason: { kind: 'ruling', reason: { text: 'ask before each send', credits: [] }, sendID },
      choices: [
        { choice: 'approve', label: 'Approve' },
        { choice: 'reject', label: 'Reject' },
      ],
    });

    const version = await ctx.readVersion(asked.questionID);

    await ctx.answer('owner', {
      questionID: asked.questionID,
      choice,
      seenDescriptionVersion: version,
    });

    expect({
      calls: ctx.kernel.sendsCalls,
      result: await ctx.readResultKind(asked.actionID),
    }).toStrictEqual({
      calls: [
        {
          hook: 'onAttemptAnswered',
          sendID: 'send-2',
          detail: { choice, given: null, atMs: 1_000_000 },
        },
      ],
      result: 'asked',
    });
  },
);

test('#read lists the open questions of one cause only', async () => {
  const ctx = await setupTest();

  const kept = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
  });

  await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'b', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-2' }],
  });

  const answered = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'c', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
  });

  await ctx.answer('owner', {
    questionID: answered.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  const questions = await ctx.kernel.read((ktx) =>
    ctx.kernel.questions.read(ktx, { cause: { type: 'tasks.run', id: 'run-1' }, state: 'open' }),
  );

  expect(questions.map((question) => question.id)).toStrictEqual([kept.questionID]);
});
