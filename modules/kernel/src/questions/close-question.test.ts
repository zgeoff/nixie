import { expect, test } from 'bun:test';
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

        const description = kernel.actions.draw(draft.operation, draft.input);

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
            description: draft.describe === 'failed' ? { kind: 'failed' } : description,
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

test('#expireDue expires a question at the earlier source, settles the action and queues one notice', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'check the oven', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 3_000_000, policyAtMs: 2_000_000 },
  });

  ctx.kernel.clock.nowMs = 2_000_000;

  await ctx.kernel.questions.expireDue();

  expect({
    state: await ctx.readState(asked.questionID),
    result: await ctx.kernel.actions.readResult(asked.actionID),
    events: await ctx.readKinds(),
  }).toStrictEqual({
    state: { kind: 'expired', source: 'policy', atMs: 2_000_000 },
    result: { kind: 'expired', actionID: asked.actionID, source: 'policy' },
    events: ['kernel.question-raised', 'kernel.question-expired', 'kernel.notice-queued'],
  });
});

test('#expireDue expires the other due questions when one fails to close, then reports the failure', async () => {
  const ctx = await setupTest();

  const broken = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [],
    reason: {
      kind: 'ruling',
      reason: { text: 'ask before each send', credits: [] },
      sendID: QUESTION_SCHEMAS.sendID.parse('send-broken'),
    },
    expiry: { operationAtMs: 1_999_000, policyAtMs: null },
  });

  const healthy = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'b', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 2_000_000, policyAtMs: null },
  });

  ctx.kernel.clock.nowMs = 2_000_000;

  const [expiring] = await Promise.allSettled([ctx.kernel.questions.expireDue()]);

  expect({
    expiring: expiring.status,
    broken: await ctx.readState(broken.questionID),
    healthy: await ctx.readState(healthy.questionID),
  }).toStrictEqual({
    expiring: 'rejected',
    broken: { kind: 'open' },
    healthy: { kind: 'expired', source: 'operation', atMs: 2_000_000 },
  });
});

test('#expireDue leaves a question open before its expiry', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'check the oven', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 3_000_000, policyAtMs: null },
  });

  ctx.kernel.clock.nowMs = 2_999_999;

  await ctx.kernel.questions.expireDue();

  const state = await ctx.readState(asked.questionID);

  expect(state).toStrictEqual({ kind: 'open' });
});

test('#answer answers closed to an approval that arrives at the expiry time, recording the expiry', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'feed the fish', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 3_000_000, policyAtMs: null },
  });

  const version = await ctx.readVersion(asked.questionID);

  ctx.kernel.clock.nowMs = 3_000_000;

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
  });

  expect({ result, runs: await ctx.kernel.actions.readRuns(asked.actionID) }).toStrictEqual({
    result: {
      kind: 'closed',
      state: { kind: 'expired', source: 'operation', atMs: 3_000_000 },
      result: { kind: 'expired', actionID: asked.actionID, source: 'operation' },
    },
    runs: 0,
  });
});

test('#expireDue leaves one expiry and one notice after an expiry whose transaction never committed', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'lock the gate', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 3_000_000, policyAtMs: null },
  });

  const answerer = { actor: { id: 'owner', label: 'owner' }, presence: null };
  const answer = { questionID: asked.questionID, choice: 'approve', seenDescriptionVersion: null };

  ctx.kernel.clock.nowMs = 3_000_000;

  await Promise.allSettled([
    ctx.kernel.write(async (ktx) => {
      await ctx.kernel.questions.claim(ktx, {
        questionID: asked.questionID,
        answerer,
        answer,
        input: null,
        heldAtMs: null,
      });

      throw new Error('the host died before the commit');
    }),
  ]);

  await ctx.kernel.restart().questions.expireDue();

  const kinds = await ctx.readKinds();

  expect(kinds).toStrictEqual([
    'kernel.question-raised',
    'kernel.question-expired',
    'kernel.notice-queued',
  ]);
});

test('#withdraw takes only the open questions whose cause holds the stopped run', async () => {
  const ctx = await setupTest();

  const stopped = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
  });

  const other = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'b', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-2' }],
  });

  const by = { kind: 'stop', cause: { type: 'tasks.run', id: 'run-1' } } as const;

  const count = await ctx.kernel.write((ktx) => ctx.kernel.questions.withdraw(ktx, by, []));

  expect({
    count,
    stopped: await ctx.readState(stopped.questionID),
    stoppedResult: await ctx.kernel.actions.readResult(stopped.actionID),
    other: await ctx.readState(other.questionID),
  }).toStrictEqual({
    count: 1,
    stopped: { kind: 'withdrawn', by, atMs: 1_000_000 },
    stoppedResult: { kind: 'withdrawn', actionID: stopped.actionID, by },
    other: { kind: 'open' },
  });
});

test('#answer answers closed with the withdrawal to an approval after a stop', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
  });

  const by = { kind: 'stop', cause: { type: 'tasks.run', id: 'run-1' } } as const;

  await ctx.kernel.write((ktx) => ctx.kernel.questions.withdraw(ktx, by, []));

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect(result).toStrictEqual({
    kind: 'closed',
    state: { kind: 'withdrawn', by, atMs: 1_000_000 },
    result: { kind: 'withdrawn', actionID: asked.actionID, by },
  });
});

test('#withdraw takes the questions whose held input a forget erased', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a secret', dueAtMs: 9_000_000 },
    cause: [],
  });

  const by = { kind: 'forget', subject: { type: 'notebook.page', id: 'page-1' } } as const;

  await ctx.kernel.actions.eraseInput(asked.actionID);

  const count = await ctx.kernel.write((ktx) => ctx.kernel.questions.withdraw(ktx, by, []));

  expect({ count, state: await ctx.readState(asked.questionID) }).toStrictEqual({
    count: 1,
    state: { kind: 'withdrawn', by, atMs: 1_000_000 },
  });
});

test('#answer finds nothing to approve once the held input is erased', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a secret', dueAtMs: 9_000_000 },
    cause: [],
  });

  await ctx.kernel.actions.eraseInput(asked.actionID);

  const result = await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect({ result, runs: await ctx.kernel.actions.readRuns(asked.actionID) }).toStrictEqual({
    result: {
      kind: 'closed',
      state: {
        kind: 'withdrawn',
        by: { kind: 'forget', subject: { type: 'kernel.action', id: asked.actionID } },
        atMs: 1_000_000,
      },
      result: {
        kind: 'withdrawn',
        actionID: asked.actionID,
        by: { kind: 'forget', subject: { type: 'kernel.action', id: asked.actionID } },
      },
    },
    runs: 0,
  });
});

test('#expireDue hands the expiry of a send question to sends and leaves the action unsettled', async () => {
  const ctx = await setupTest();

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-3');

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
    reason: { kind: 'ruling', reason: { text: 'ask before each send', credits: [] }, sendID },
    choices: [
      { choice: 'approve', label: 'Approve' },
      { choice: 'reject', label: 'Reject' },
    ],
    expiry: { operationAtMs: null, policyAtMs: 2_000_000 },
  });

  ctx.kernel.clock.nowMs = 2_000_000;

  await ctx.kernel.questions.expireDue();

  expect({
    calls: ctx.kernel.sendsCalls,
    result: await ctx.readResultKind(asked.actionID),
    notices: await ctx.countKinds('kernel.notice-queued'),
  }).toStrictEqual({
    calls: [{ hook: 'onQuestionClosed', sendID: 'send-3', detail: { state: 'expired', by: null } }],
    result: 'asked',
    notices: 0,
  });
});

test('#withdraw hands a stop of a send question to sends and leaves the action unsettled', async () => {
  const ctx = await setupTest();

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-3');

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
    reason: { kind: 'ruling', reason: { text: 'ask before each send', credits: [] }, sendID },
    choices: [
      { choice: 'approve', label: 'Approve' },
      { choice: 'reject', label: 'Reject' },
    ],
    expiry: { operationAtMs: null, policyAtMs: 2_000_000 },
  });

  ctx.kernel.clock.nowMs = 2_000_000;

  await ctx.kernel.write((ktx) =>
    ctx.kernel.questions.withdraw(
      ktx,
      { kind: 'stop', cause: { type: 'tasks.run', id: 'run-1' } },
      [],
    ),
  );

  expect({
    calls: ctx.kernel.sendsCalls,
    result: await ctx.readResultKind(asked.actionID),
    notices: await ctx.countKinds('kernel.notice-queued'),
  }).toStrictEqual({
    calls: [
      {
        hook: 'onQuestionClosed',
        sendID: 'send-3',
        detail: {
          state: 'withdrawn',
          by: { kind: 'stop', cause: { type: 'tasks.run', id: 'run-1' } },
        },
      },
    ],
    result: 'asked',
    notices: 0,
  });
});

test('#withdraw keeps a question about an unknown send open when its task stops', async () => {
  const ctx = await setupTest();

  const sendID = QUESTION_SCHEMAS.sendID.parse('send-4');

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [{ type: 'tasks.run', id: 'run-1' }],
    reason: { kind: 'unknown-send', sendID, attempts: 1 },
    choices: [
      { choice: 'retry', label: 'Try again' },
      { choice: 'happened', label: 'It happened' },
      { choice: 'drop', label: 'Drop it' },
    ],
  });

  await ctx.kernel.write((ktx) =>
    ctx.kernel.questions.withdraw(
      ktx,
      { kind: 'stop', cause: { type: 'tasks.run', id: 'run-1' } },
      [],
    ),
  );

  const state = await ctx.readState(asked.questionID);

  expect({ state, calls: ctx.kernel.sendsCalls }).toStrictEqual({
    state: { kind: 'open' },
    calls: [],
  });
});

test('#withdraw on a forget of the action withdraws its question, whose description reads as failed', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a private note', dueAtMs: 9_000_000 },
    cause: [],
  });

  const erased = await ctx.kernel.eraseSubject({ type: 'kernel.action', id: asked.actionID });

  await ctx.kernel.write((ktx) =>
    ctx.kernel.questions.withdraw(
      ktx,
      { kind: 'forget', subject: { type: 'kernel.action', id: asked.actionID } },
      erased,
    ),
  );

  const question = await ctx.readQuestion(asked.questionID);

  expect({ state: question?.state.kind, description: question?.description }).toStrictEqual({
    state: 'withdrawn',
    description: { kind: 'failed' },
  });
});

test('#answer leaves no copy of the action in question events once the action is forgotten', async () => {
  const ctx = await setupTest();

  const asked = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a private note', dueAtMs: 9_000_000 },
    cause: [],
  });

  const version = await ctx.readVersion(asked.questionID);

  await ctx.answer('owner', {
    questionID: asked.questionID,
    choice: 'approve',
    seenDescriptionVersion: version,
    edits: [{ path: ['text'], value: 'another private note' }],
  });

  const events = await ctx.kernel.readEvents();

  const questionEvents = events.filter((event) => event.subjectID === asked.questionID);

  await ctx.kernel.eraseSubject({ type: 'kernel.action', id: asked.actionID });

  const payloads = await Promise.all(
    questionEvents.map((event) => ctx.kernel.readPayload(event.eventID)),
  );

  expect(payloads.map((payload) => payload.kind)).toStrictEqual(['erased', 'erased']);
});

test('#rebuild gives the same question and notice rows as the live projection', async () => {
  const ctx = await setupTest();

  await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'a', dueAtMs: 9_000_000 },
    cause: [],
    expiry: { operationAtMs: 2_000_000, policyAtMs: null },
  });

  const rejected = await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'b', dueAtMs: 9_000_000 },
    cause: [],
  });

  await ctx.seed.askedAction({
    operation: 'reminders.set',
    input: { text: 'c', dueAtMs: 9_000_000 },
    cause: [],
  });

  await ctx.answer('owner', {
    questionID: rejected.questionID,
    choice: 'reject',
    seenDescriptionVersion: null,
  });

  ctx.kernel.clock.nowMs = 2_000_000;

  await ctx.kernel.questions.expireDue();

  ctx.kernel.replies.push('wait');

  await ctx.kernel.write((ktx) => ctx.kernel.notices.deliverDue(ktx, 2_000_000));

  const live = await ctx.kernel.readTables();

  await ctx.kernel.rebuild();

  const tables = await ctx.kernel.readTables();

  expect(tables).toStrictEqual(live);
});
