import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import { createQuestionsTestKernel } from './test-utils/create-questions-test-kernel.ts';

interface RaiseDraft {
  readonly reasonText: string;
  readonly detail: string;
  readonly sentence: string;
}

interface RaisedEventDraft {
  readonly reasonJSON: string;
  readonly payload: Readonly<Record<string, string>>;
}

async function setupTest() {
  const kernel = await createQuestionsTestKernel(1_000_000);

  const reminderInput = z.object({ dueAtMs: z.number() });

  kernel.actions.define('reminders.set', {
    input: reminderInput,
    describe: () => ({ sentence: 'Remind you later.', fields: [] }),
  });

  return {
    kernel,
    raise: async (draft: RaiseDraft) => {
      const actionID = await kernel.write((ktx) =>
        kernel.actions.insert(ktx, {
          operation: 'reminders.set',
          actor: { id: 'assistant', label: 'Assistant' },
          cause: [{ type: 'agent.thread', id: 'thread-1' }],
          input: { dueAtMs: 5_000_000 },
        }),
      );

      const raised = await kernel.write((ktx) =>
        kernel.questions.raise(ktx, {
          actionID,
          reason: {
            kind: 'ruling',
            reason: {
              text: draft.reasonText,
              credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
              detail: { pattern: draft.detail },
            },
            sendID: null,
          },
          choices: [
            { choice: 'approve', label: 'Approve' },
            { choice: 'reject', label: 'Reject' },
          ],
          description: {
            kind: 'drawn',
            value: { sentence: draft.sentence, fields: [] },
            version: 'version-1',
          },
          expiry: { operationAtMs: null, policyAtMs: null },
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
    reject: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      const description = questions.find((question) => question.id === questionID)?.description;

      invariant(description?.kind === 'drawn', 'the open question has a drawn description');

      return kernel.questions.answer(
        { actor: { id: 'owner', label: 'Owner' }, presence: null },
        {
          questionID: QUESTION_SCHEMAS.questionID.parse(questionID),
          choice: 'reject',
          seenDescriptionVersion: description.version,
        },
      );
    },

    // Writes a raised event as given, for shapes the kernel no longer writes.
    writeRaisedEvent: async (draft: RaisedEventDraft) => {
      const actionID = await kernel.write((ktx) =>
        kernel.actions.insert(ktx, {
          operation: 'reminders.set',
          actor: { id: 'assistant', label: 'Assistant' },
          cause: [{ type: 'agent.thread', id: 'thread-1' }],
          input: { dueAtMs: 5_000_000 },
        }),
      );

      await kernel.write((ktx) =>
        ktx.append({
          kind: 'kernel.question-raised',
          subject: { type: 'kernel.question', id: ktx.newID() },
          clear: {
            actionID,
            reason: 'ruling',
            reasonJSON: draft.reasonJSON,
            sendID: null,
            choicesJSON: JSON.stringify([{ choice: 'reject', label: 'Reject' }]),
            expiresAtMs: null,
            expirySource: null,
            descriptionVersion: null,
          },
          payload: draft.payload,
        }),
      );

      return actionID;
    },
    readQuestion: async (questionID: string) => {
      const questions = await kernel.read((ktx) => kernel.questions.read(ktx, {}));

      return questions.find((question) => question.id === questionID);
    },
    readRaisedEventID: async (questionID: string) => {
      const events = await kernel.readEvents();

      return events.find(
        (event) => event.kind === 'kernel.question-raised' && event.subjectID === questionID,
      )?.eventID;
    },
    readFileHolders: (texts: readonly string[]) => {
      const bytes = new TextDecoder('latin1').decode(kernel.readBytes());

      return texts.filter((text) => bytes.includes(text));
    },
  };
}

test('#raise keeps the reason and description of a question out of the database file', async () => {
  const ctx = await setupTest();

  await ctx.raise({
    reasonText: 'the rule sentinel-name-4417 asks before reminders.set (sentinel-note-8290)',
    detail: 'sentinel-detail-3306',
    sentence: 'Remind you about sentinel-sentence-5512.',
  });

  expect(
    ctx.readFileHolders([
      'sentinel-name-4417',
      'sentinel-note-8290',
      'sentinel-detail-3306',
      'sentinel-sentence-5512',
      'kernel.question-raised',
      'rule-7',
    ]),
  ).toStrictEqual(['kernel.question-raised', 'rule-7']);
});

test('#read gives an open question the reason it was raised with', async () => {
  const ctx = await setupTest();

  const raised = await ctx.raise({
    reasonText: 'the rule hedges asks before reminders.set (only in spring)',
    detail: 'spring',
    sentence: 'Remind you about the hedges.',
  });

  const question = await ctx.readQuestion(raised.questionID);

  expect(question?.reason).toStrictEqual({
    kind: 'ruling',
    reason: {
      text: 'the rule hedges asks before reminders.set (only in spring)',
      credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
      detail: { pattern: 'spring' },
    },
    sendID: null,
  });
});

test('#read gives a closed question the reason and description it was raised with', async () => {
  const ctx = await setupTest();

  const raised = await ctx.raise({
    reasonText: 'the rule bulbs asks before reminders.set',
    detail: 'bulbs',
    sentence: 'Remind you to plant the bulbs.',
  });

  await ctx.reject(raised.questionID);

  const question = await ctx.readQuestion(raised.questionID);

  expect({ reason: question?.reason, description: question?.description }).toStrictEqual({
    reason: {
      kind: 'ruling',
      reason: {
        text: 'the rule bulbs asks before reminders.set',
        credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
        detail: { pattern: 'bulbs' },
      },
      sendID: null,
    },
    description: {
      kind: 'drawn',
      value: { sentence: 'Remind you to plant the bulbs.', fields: [] },
      version: 'version-1',
    },
  });
});

test('#read gives the same reason and description after a restart and a rebuild', async () => {
  const ctx = await setupTest();

  const raised = await ctx.raise({
    reasonText: 'the rule compost asks before reminders.set',
    detail: 'compost',
    sentence: 'Remind you to turn the compost.',
  });

  await ctx.reject(raised.questionID);
  await ctx.kernel.rebuild();

  const restarted = ctx.kernel.restart();

  const questions = await restarted.read((ktx) => restarted.questions.read(ktx, {}));

  expect(
    questions.map((question) => ({ reason: question.reason, description: question.description })),
  ).toStrictEqual([
    {
      reason: {
        kind: 'ruling',
        reason: {
          text: 'the rule compost asks before reminders.set',
          credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
          detail: { pattern: 'compost' },
        },
        sendID: null,
      },
      description: {
        kind: 'drawn',
        value: { sentence: 'Remind you to turn the compost.', fields: [] },
        version: 'version-1',
      },
    },
  ]);
});

test('#read keeps the credits of a question whose raised event was erased, and drops its words', async () => {
  const ctx = await setupTest();

  const raised = await ctx.raise({
    reasonText: 'the rule sentinel-name-6120 asks before reminders.set',
    detail: 'sentinel-detail-6121',
    sentence: 'Remind you about sentinel-sentence-6122.',
  });

  await ctx.reject(raised.questionID);

  const eventID = await ctx.readRaisedEventID(raised.questionID);

  invariant(eventID !== undefined, 'the question has its raised event');

  await ctx.kernel.erasePayloads([eventID]);

  const question = await ctx.readQuestion(raised.questionID);

  expect({ reason: question?.reason, description: question?.description }).toStrictEqual({
    reason: {
      kind: 'ruling',
      reason: {
        text: 'The reason was erased with the action.',
        credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
      },
      sendID: null,
    },
    description: { kind: 'failed' },
  });
});

test.each([
  {
    name: 'the reason in the clear, as a store from before sealing holds it',
    reasonJSON: JSON.stringify({
      kind: 'ruling',
      reason: { text: 'the rule ferns asks before reminders.set', credits: [] },
      sendID: null,
    }),
    payload: {},
  },
  {
    name: 'a sealed reason of the wrong shape',
    reasonJSON: JSON.stringify({ kind: 'ruling', credits: [], sendID: null }),
    payload: { reasonJSON: JSON.stringify({ words: 'ferns' }) },
  },
  {
    name: 'a sealed payload of the wrong shape',
    reasonJSON: JSON.stringify({ kind: 'ruling', credits: [], sendID: null }),
    payload: { reasonJSON: '7', descriptionJSON: 'not json' },
  },
])(
  '#read lists a question raised with $name, with a reason that could not be read',
  async (row) => {
    const ctx = await setupTest();

    const actionID = await ctx.writeRaisedEvent({
      reasonJSON: row.reasonJSON,
      payload: row.payload,
    });

    const questions = await ctx.kernel.read((ktx) => ctx.kernel.questions.read(ktx, {}));

    expect(questions.map((question) => [question.actionID, question.reason])).toStrictEqual([
      [
        actionID,
        {
          kind: 'ruling',
          reason: { text: 'The reason could not be read.', credits: [] },
          sendID: null,
        },
      ],
    ]);
  },
);
