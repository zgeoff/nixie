import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildMockCallerSource } from '../test-utils/build-mock-caller-source.ts';

interface NotebookTables {
  readonly notebook_notes: { note_id: string };
}

async function setupTest() {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [],
  });

  const write = kit.operation({
    description: 'Writes a note.',
    input: z.object({ title: z.string() }),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Write the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const notebook = kit.feature({ operations: { 'notebook.write': write } });

  const rules = createRules({
    callers: buildMockCallerSource(),
    readZone: () => Promise.resolve('Australia/Sydney'),
    consent: {
      you: 'owner',
      widenByRule: [],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: [],
      tapLevels: 'none',
      isPresent: () => false,
      questionLimitMs: 7 * 24 * 60 * 60 * 1000,
    },
  });

  const features = [rules.feature, notebook] as const;

  const testHost = await startTestHost({
    features,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: rules.policy,

    // 11:00 in Sydney, so the next midnight there is 13:00 UTC
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
    'rules.end-mandate',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.propose-mandate',
    'notebook.write',
  ]);

  return {
    clock: testHost.clock,

    // Gives the one mandate rule a second version with this body, as an earlier release stored it.
    writeStoredVersion: (body: JsonObject) =>
      testHost.write(rules.feature, async (tx) => {
        const held = await tx.db
          .selectFrom('rules_mandate_rules')
          .selectAll()
          .executeTakeFirstOrThrow();

        const subject = { type: 'rules.rule', id: held.item_id } as const;

        await tx.append({
          kind: 'rules.rule-edited',
          subject,
          clear: { versions: { change: 'edit', version: 2 } },
          payload: { body },
        });

        await tx.append({
          kind: 'rules.mandate-rule-written',
          subject,
          clear: {
            actionID: held.action_id,
            expiresAtMs: Date.UTC(2031, 2, 3, 13),
            version: 2,
          },
        });
      }),
    owner,
    propose: (input: Record<string, unknown>) =>
      assistant.actByName('rules.propose-mandate', input),
    writeNote: () => assistant.act('notebook.write', { title: 'Seed list' }),
    runDue: () => testHost.runWorker('kernel.due'),
    answer: async (choice: 'approve' | 'reject') => {
      const open = await owner.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
      invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

      return owner.act('kernel.answer', {
        questionID: open.value[0].id,
        choice,
        seenDescriptionVersion: open.value[0].description.version,
      });
    },
    readQuestions: async () => {
      const listed = await owner.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'you can list the questions');

      return listed.value;
    },
    readRules: async () => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      return listed.value.map((rule) => rule.body);
    },
  };
}

test('it flags a stored rule that needs review and ends it with its mandate', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Spring notes',
    rules: [{ ruling: 'allow', effects: ['notebook.*'] }],
  });

  await ctx.answer('approve');

  await ctx.writeStoredVersion({
    name: 'Spring notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    needsReview: true,
  });

  const result = await ctx.owner.act('rules.list', {});

  invariant(result.kind === 'done');

  const [entry] = result.value;

  invariant(entry?.mandateID !== null && entry?.mandateID !== undefined);

  expect(entry).toMatchObject({
    body: { effects: ['notebook.write'] },
    issues: [expect.stringContaining('Review')],
  });

  const ended = await ctx.owner.act('rules.end-mandate', { mandate: entry.mandateID });
  const remaining = await ctx.readRules();

  expect([ended.kind, remaining]).toStrictEqual(['done', []]);
});

test('it writes no rule until you answer the card', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
  });

  const rules = await ctx.readRules();

  expect({ proposed: proposed.kind, rules }).toStrictEqual({
    proposed: 'asked',
    rules: [],
  });
});

test('it shows each rule on the card in plain words, with its condition and its note apart', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [
      { ruling: 'allow', effects: ['notebook.write'], impact: { undoable: true } },
      {
        ruling: 'allow',
        effects: ['notebook.tag'],
        condition: 'now.getHours("UTC") < 17',
        note: 'Only before five.',
      },
      { ruling: 'allow', effects: ['notebook.read'], note: 'Read before adding an entry.' },
    ],
  });

  const [question] = await ctx.readQuestions();

  expect(question?.description).toStrictEqual({
    kind: 'drawn',
    version: expect.any(String),
    value: {
      sentence:
        'Allow notebook.write when it can be undone. Allow notebook.tag, when its condition holds. Allow notebook.read.',
      fields: [
        { label: 'Title', value: '"Notes today"' },
        { label: 'Ends', value: 'Tue 4 Mar 2031 at 00:00 (Australia/Sydney)' },
        { label: 'Rule 1', value: 'Allow notebook.write when it can be undone.' },
        { label: 'Rule 2', value: 'Allow notebook.tag, when its condition holds.' },
        { label: 'Rule 2 condition', value: 'the hour in UTC is before 17' },
        { label: 'Rule 2 condition as written', value: 'now.getHours("UTC") < 17' },
        { label: 'Rule 2 note by nixie', value: 'Only before five.' },
        { label: 'Rule 3', value: 'Allow notebook.read.' },
        { label: 'Rule 3 note by nixie', value: 'Read before adding an entry.' },
      ],
      approveLabel: 'Start the mandate',
    },
  });
});

test('it writes every rule with the approved deadline and leaves proposal history out of the result sources', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Earlier request',
    rules: [{ ruling: 'allow', effects: ['notebook.tag'] }],
  });

  await ctx.answer('reject');

  await ctx.propose({
    title: 'Notes today',
    rules: [
      { ruling: 'allow', effects: ['notebook.write'] },
      { ruling: 'allow', effects: ['notebook.tag'], impact: { undoable: true } },
    ],
  });

  const answered = await ctx.answer('approve');

  invariant(
    answered.kind === 'done' && answered.value.kind === 'answered',
    'the card was answered',
  );

  expect(answered.value.result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [
      { type: 'rules.rule', id: expect.any(String) },
      { type: 'rules.rule', id: expect.any(String) },
      { type: 'rules.mandate', id: expect.any(String) },
    ],
    value: {
      mandate: expect.stringMatching(/^man_/u),
      expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
      rules: [
        {
          rule: expect.stringMatching(/^rul_/u),
          words: '**Allow** `notebook.write`, until 2031-03-04T00:00:00+11:00.',
        },
        {
          rule: expect.stringMatching(/^rul_/u),
          words: '**Allow** `notebook.tag` when it can be undone, until 2031-03-04T00:00:00+11:00.',
        },
      ],
    },
  });
});

test('it writes the rules when you say yes, each with the end and never the title', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T06:00:00+00:00'),
  });

  await ctx.answer('approve');

  const rules = await ctx.readRules();

  expect(rules).toStrictEqual([
    {
      name: 'mandate rule',
      ruling: 'allow',
      effects: ['notebook.write'],
      expiresAtMs: Date.parse('2031-03-03T06:00:00Z'),
    },
  ]);
});

test('it writes no rule when you say no', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
  });

  await ctx.answer('reject');

  const rules = await ctx.readRules();

  expect(rules).toStrictEqual([]);
});

test('it lapses the card at the end of the mandate, and writes no rule', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T06:00:00+00:00'),
  });

  ctx.clock.advance(6 * 60 * 60 * 1000);

  await ctx.runDue();

  const open = await ctx.readQuestions();
  const rules = await ctx.readRules();

  expect({ open, rules }).toStrictEqual({
    open: [],
    rules: [],
  });
});

test('it refuses a mandate with a rule that is not an allow rule', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.propose({
    title: 'Never mind',
    rules: [{ ruling: 'deny', effects: ['notebook.write'] }],
  });

  expect(proposed.kind).toBe('invalid');
});

test('it refuses a title of only spaces as invalid, and asks nobody', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.propose({
    title: '   ',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
  });

  const open = await ctx.readQuestions();

  expect({ proposed, open }).toStrictEqual({
    proposed: {
      kind: 'invalid',
      issues: [
        {
          path: ['title'],
          message: 'Give the mandate a title with more than spaces in it.',
        },
      ],
    },
    open: [],
  });
});

test('it closes the card as expired on a yes after the end, before any sweep, and writes no rule', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes for an hour',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T01:00:00+00:00'),
  });

  ctx.clock.advance(2 * 60 * 60 * 1000);

  const answered = await ctx.answer('approve');
  const rules = await ctx.readRules();

  expect({ answered, rules }).toMatchObject({
    answered: {
      kind: 'done',
      value: { kind: 'closed', state: { kind: 'expired', source: 'operation' } },
    },
    rules: [],
  });
});

test('it refuses an expiry in the past, and asks nobody', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.propose({
    title: 'Too late',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2000-01-01T00:00:00Z'),
  });

  const open = await ctx.readQuestions();

  expect({ proposed, open }).toStrictEqual({
    proposed: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        code: 'expires_past',
        message:
          'That end has passed: it is 2031-03-03T11:00:00+11:00 now. Propose the mandate again with a later until, or leave until out for the next midnight.',
        nowMs: Date.parse('2031-03-03T00:00:00Z'),
      },
      sentence:
        'That end has passed: it is 2031-03-03T11:00:00+11:00 now. Propose the mandate again with a later until, or leave until out for the next midnight.',
    },
    open: [],
  });
});

test('it refuses a condition that fails its check, naming the rule', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.propose({
    title: 'Evening notes',
    rules: [
      { ruling: 'allow', effects: ['notebook.write'] },
      { ruling: 'allow', effects: ['notebook.write'], condition: 'now <', note: 'in the evening' },
    ],
  });

  expect(proposed).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'invalid_condition',
      faults: [expect.stringMatching(/^rules\.2\.condition: /u)],
      message: expect.stringMatching(
        /^nixie can't use this mandate: rules\.2\.condition: .+\. Fix each fault and propose it again\. /u,
      ),
    },
  });
});

test('it asks for a mandate even while an allow rule covers every action', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'anything', ruling: 'allow' },
  });

  const proposed = await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
  });

  expect(proposed).toMatchObject({
    kind: 'asked',
    reason: { text: 'it widens access, so it always asks' },
  });
});

test('it lets an action the mandate covers run while the mandate lasts', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T06:00:00+00:00'),
  });

  await ctx.answer('approve');

  const written = await ctx.writeNote();

  expect(written.kind).toBe('done');
});

test('it asks again for an action the mandate covered once the mandate ends', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes today',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-03T06:00:00+00:00'),
  });

  await ctx.answer('approve');

  ctx.clock.advance(6 * 60 * 60 * 1000);

  const written = await ctx.writeNote();

  expect(written.kind).toBe('asked');
});

test('it keeps a mandate in force for weeks, past the time its card could wait', async () => {
  const ctx = await setupTest();

  await ctx.propose({
    title: 'Notes while the move lasts',
    rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
    until: Date.parse('2031-03-20T00:00:00+00:00'),
  });

  const answered = await ctx.answer('approve');

  ctx.clock.advance(16 * 24 * 60 * 60 * 1000);

  const written = await ctx.writeNote();

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      result: { kind: 'done', value: { expiresAtMs: Date.parse('2031-03-20T00:00:00Z') } },
    },
  });

  expect(written.kind).toBe('done');
});
