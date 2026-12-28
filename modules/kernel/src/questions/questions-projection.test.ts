import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { buildTestPump } from '../holds/test-utils/build-test-pump.ts';
import type { PumpOutside } from '../holds/test-utils/build-test-pump.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { readTestKernel } from '../test-utils/read-test-kernel.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID, OutboxReceipt, QuestionID, Ruling, RulingReason } from '../types.ts';

interface RaisedEventDraft {
  readonly actionID: ActionID;
  readonly reasonJSON: string;
  readonly payload: Readonly<Record<string, string>>;
}

async function setupTest() {
  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const rule: { reason: RulingReason } = { reason: { text: 'ask before tending', credits: [] } };
  const receipts: OutboxReceipt[] = [];

  const testHost = await startTestHost({
    features: [buildTestPump(outside)],
    startMs: 1_000_000,
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.operation === 'pump.sow' && input.check.kind === 'new'
          ? { kind: 'ask', reason: rule.reason }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
    outbox: () => Promise.resolve(receipts.shift() ?? { kind: 'delivered' }),
  });

  const readQuestions = async (host: typeof testHost) => {
    const listed = await host.capability().act('kernel.questions', {});

    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    return listed.value;
  };

  return {
    testHost,
    outside,
    rule,
    receipts,
    askToSow: async (bed: string) => {
      const asked = await testHost.capability().act('pump.sow', { bed });

      invariant(asked.kind === 'asked', `the sowing ended ${asked.kind}`);

      return asked;
    },
    reject: (questionID: QuestionID) =>
      testHost
        .capability()
        .act('kernel.answer', { questionID, choice: 'reject', seenDescriptionVersion: null }),
    forgetAction: (actionID: ActionID) =>
      testHost
        .capability()
        .act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    readQuestions,
    readWords: async (host: typeof testHost) => {
      const questions = await readQuestions(host);

      return questions.map((question) => ({
        reason: question.reason,
        description: question.description,
      }));
    },
    rebuild: async () => {
      await seedStaleProjections(testHost.store);

      return testHost.restart();
    },
    readTables: (host: typeof testHost) =>
      readTestKernel(host, async (_context, ktx) => ({
        questions: await ktx.db
          .selectFrom('kernel_questions')
          .selectAll()
          .orderBy('question_id')
          .execute(),
        notices: await ktx.db
          .selectFrom('kernel_notices')
          .selectAll()
          .orderBy('notice_id')
          .execute(),
      })),
    dropQuestionRows: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await KERNEL_OWNER.toTables(tx).deleteFrom('kernel_questions').execute();
      }),

    // Writes a raised event as given, for shapes the kernel no longer writes.
    writeRaisedEvent: async (draft: RaisedEventDraft) => {
      const write = await readTestKernel(testHost, (context) => Promise.resolve(context.write));

      await write((ktx) =>
        ktx.append({
          kind: 'kernel.question-raised',
          subject: { type: 'kernel.question', id: ktx.newID() },
          clear: {
            actionID: draft.actionID,
            reason: 'ruling',
            reasonJSON: draft.reasonJSON,
            sendID: null,
            choicesJSON: JSON.stringify([{ choice: 'reject', label: 'Reject' }]),
            expiresAtMs: null,
            expirySource: null,
            descriptionVersion: null,
            deadlineMs: null,
          },
          payload: draft.payload,
        }),
      );
    },
    readTextsInFile: (texts: readonly string[]) => {
      const bytes = new TextDecoder('latin1').decode(testHost.store.readBytes());

      return texts.filter((text) => bytes.includes(text));
    },
  };
}

test('it keeps the reason and description of a question out of the database file', async () => {
  const ctx = await setupTest();

  ctx.rule.reason = {
    text: 'the rule marker-name-4417 asks before pump.sow (marker-note-8290)',
    credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
    detail: { pattern: 'marker-detail-3306' },
  };

  await ctx.askToSow('marker-sentence-5512');

  const texts = ctx.readTextsInFile([
    'marker-name-4417',
    'marker-note-8290',
    'marker-detail-3306',
    'marker-sentence-5512',
    'kernel.question-raised',
    'rule-7',
  ]);

  expect(texts).toStrictEqual(['kernel.question-raised', 'rule-7']);
});

test('it lists an open question with the reason it was raised with', async () => {
  const ctx = await setupTest();

  ctx.rule.reason = {
    text: 'the rule hedges asks before pump.sow (only in spring)',
    credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
    detail: { pattern: 'spring' },
  };

  await ctx.askToSow('north');

  const words = await ctx.readWords(ctx.testHost);

  expect(words.map((question) => question.reason)).toStrictEqual([
    {
      kind: 'ruling',
      reason: {
        text: 'the rule hedges asks before pump.sow (only in spring)',
        credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
        detail: { pattern: 'spring' },
      },
      sendID: null,
    },
  ]);
});

test('it lists a closed question with the words it was raised with, and the same after a rebuild', async () => {
  const ctx = await setupTest();

  ctx.rule.reason = {
    text: 'the rule compost asks before pump.sow',
    credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
    detail: { pattern: 'compost' },
  };

  const asked = await ctx.askToSow('north');
  const stored = await ctx.readTables(ctx.testHost);

  const version = stored.questions[0]?.description_version;

  invariant(typeof version === 'string', 'the question was raised with a drawn description');

  await ctx.reject(asked.questionID);

  ctx.outside.sentence = 'Dig';

  const live = await ctx.readWords(ctx.testHost);
  const rebuilt = await ctx.rebuild();
  const replayed = await ctx.readWords(rebuilt);

  const raised = [
    {
      reason: {
        kind: 'ruling' as const,
        reason: {
          text: 'the rule compost asks before pump.sow',
          credits: [{ item: { type: 'rules.rule' as const, id: 'rule-7' }, version: 3 }],
          detail: { pattern: 'compost' },
        },
        sendID: null,
      },
      description: {
        kind: 'drawn' as const,
        value: { sentence: 'Tend north', fields: [] },
        version,
      },
    },
  ];

  expect({ live, replayed }).toStrictEqual({ live: raised, replayed: raised });
});

test('it keeps the credits of a closed question whose action is forgotten, and keeps its words', async () => {
  const ctx = await setupTest();

  ctx.rule.reason = {
    text: 'the rule compost asks before pump.sow',
    credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
    detail: { pattern: 'compost' },
  };

  const asked = await ctx.askToSow('north');

  await ctx.reject(asked.questionID);
  await ctx.forgetAction(asked.actionID);

  const words = await ctx.readWords(ctx.testHost);

  expect(words).toStrictEqual([
    {
      reason: {
        kind: 'ruling',
        reason: {
          text: 'the rule compost asks before pump.sow',
          detail: { pattern: 'compost' },
          credits: [{ item: { type: 'rules.rule', id: 'rule-7' }, version: 3 }],
        },
        sendID: null,
      },
      description: expect.objectContaining({ kind: 'drawn' }),
    },
  ]);
});

test('it gives the same question and notice rows after a rebuild', async () => {
  const ctx = await setupTest();

  ctx.outside.expiresAtMs = 2_000_000;

  await ctx.askToSow('north');

  ctx.outside.expiresAtMs = null;

  const rejected = await ctx.askToSow('east');

  await ctx.askToSow('south');
  await ctx.reject(rejected.questionID);

  ctx.testHost.clock.advance(1_000_000);
  ctx.receipts.push({ kind: 'wait', reason: 'the thread is busy' });

  await ctx.testHost.runWorker('kernel.due');

  const live = await ctx.readTables(ctx.testHost);

  await ctx.dropQuestionRows();

  const rebuilt = await ctx.rebuild();
  const replayed = await ctx.readTables(rebuilt);

  expect(live.questions.map((row) => row.state).toSorted()).toStrictEqual([
    'answered',
    'expired',
    'open',
  ]);

  expect(live.notices.map((row) => row.state).toSorted()).toStrictEqual(['delivered', 'pending']);
  expect(replayed).toStrictEqual(live);
});

test.each([
  {
    name: 'the reason in the clear, as a store from before sealing holds it',
    reasonJSON: JSON.stringify({
      kind: 'ruling',
      reason: { text: 'the rule ferns asks before pump.sow', credits: [] },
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
])('it lists a question raised with $name, with a reason that could not be read', async (row) => {
  const ctx = await setupTest();
  const asked = await ctx.askToSow('north');

  await ctx.dropQuestionRows();

  await ctx.writeRaisedEvent({
    actionID: asked.actionID,
    reasonJSON: row.reasonJSON,
    payload: row.payload,
  });

  const questions = await ctx.readQuestions(ctx.testHost);

  expect(questions.map((question) => [question.actionID, question.reason])).toStrictEqual([
    [
      asked.actionID,
      {
        kind: 'ruling',
        reason: { text: 'The reason could not be read.', credits: [] },
        sendID: null,
      },
    ],
  ]);
});
