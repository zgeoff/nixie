import { expect, test } from 'bun:test';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createRules } from '../create-rules.ts';
import { buildMockCallerSource } from '../test-utils/build-mock-caller-source.ts';
import type { RuleBody } from '../types.ts';

async function setupTest() {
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

  const features = [rules.feature] as const;

  const testHost = await startTestHost({
    features,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'helper', label: 'a helper' },
    ],
    policy: rules.policy,

    // 11:00 in Sydney, so the next midnight there is 13:00 UTC
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.forget',
    'kernel.questions',
    'rules.change',
    'rules.list',
    'rules.list-standing',
    'rules.propose-mandate',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'rules.end-mandate',
    'rules.list',
    'rules.propose-mandate',
    'rules.list-standing',
  ]);

  const helper = testHost.host.capability({ id: 'helper', label: 'a helper' }, [
    'rules.propose-mandate',
  ]);

  // the assistant lists without asking, as the starter rules let it
  await owner.act('rules.change', {
    kind: 'write',
    body: { name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] },
  });

  const answer = async (choice: 'approve' | 'reject') => {
    const open = await owner.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
    invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

    await owner.act('kernel.answer', {
      questionID: open.value[0].id,
      choice,
      seenDescriptionVersion: open.value[0].description.version,
    });
  };

  return {
    owner,
    clock: testHost.clock,
    runDue: () => testHost.runWorker('kernel.due'),
    answer,
    propose: (title: string, expires?: string) =>
      assistant.act('rules.propose-mandate', {
        title,
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        ...(expires === undefined ? {} : { until: Date.parse(expires) }),
      }),
    proposeAsHelper: (title: string) =>
      helper.act('rules.propose-mandate', {
        title,
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      }),
    proposeWith: (input: Record<string, unknown>) =>
      assistant.actByName('rules.propose-mandate', input),
    writeRule: (body: RuleBody) => owner.act('rules.change', { kind: 'write', body }),
    retireActiveRule: async (name: string) => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      const rule = listed.value.find((one) => one.state === 'active' && one.body?.name === name);

      invariant(rule !== undefined, `no rule is named ${name}`);

      await owner.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },
    assistant,
    restoreRule: async (name: string) => {
      const listed = await owner.act('rules.list', { state: 'retired' });

      invariant(listed.kind === 'done', 'you can list the rules');

      const rule = listed.value.find((one) => one.body?.name === name);

      invariant(rule !== undefined, `no retired rule is named ${name}`);

      await owner.act('rules.change', { kind: 'restore', rule: rule.rule, base: rule.version });
    },
    forgetAction: async (actionID: string) => {
      const forgotten = await owner.act('kernel.forget', {
        subject: { type: 'kernel.action', id: actionID },
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
    },
    listAsYou: async () => {
      const listed = await owner.act('rules.list-standing', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value;
    },

    // the assistant's list, in work that the subject caused
    listStandingFor: async (cause: SubjectRef) => {
      const caller = testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['rules.list-standing'],
        { cause: [cause] },
      );

      const listed = await caller.act('rules.list-standing', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value;
    },
    listStanding: async () => {
      const listed = await assistant.act('rules.list-standing', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return listed.value;
    },
  };
}

test('it lists one mandate in each state, the newest first', async () => {
  const ctx = await setupTest();

  await ctx.propose('Expired one', '2031-03-03T01:00:00+00:00');
  await ctx.answer('approve');
  await ctx.propose('Lapsed one', '2031-03-03T01:00:00+00:00');

  ctx.clock.advance(60 * 60 * 1000);

  await ctx.runDue();
  await ctx.propose('Rejected one');
  await ctx.answer('reject');
  await ctx.propose('Ended one');
  await ctx.answer('approve');
  await ctx.retireActiveRule('mandate rule');
  await ctx.propose('Active one');
  await ctx.answer('approve');
  await ctx.propose('Pending one');

  const listed = await ctx.listStanding();

  expect(listed.mandates.map((mandate) => [mandate.title, mandate.state])).toStrictEqual([
    ['Pending one', 'pending'],
    ['Active one', 'active'],
    ['Ended one', 'ended'],
    ['Rejected one', 'rejected'],
    ['Lapsed one', 'lapsed'],
    ['Expired one', 'expired'],
  ]);
});

test('it lists all 50 proposals at the limit, newest first', async () => {
  const ctx = await setupTest();

  const proposals = Array.from({ length: 50 }, (_, index) => `Update harvest record ${index + 1}`);

  for (const title of proposals) {
    const proposal = await ctx.propose(title);

    invariant(proposal.kind === 'asked', `the proposal ended ${proposal.kind}`);
  }

  const listed = await ctx.listStanding();

  expect(listed.mandates.map((mandate) => mandate.title)).toStrictEqual(proposals.toReversed());
});

test('it lets the assistant end the active mandate outside the newest 50 using the full rule list', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'Manage harvest mandates',
    ruling: 'allow',
    effects: ['rules.list', 'rules.end-mandate'],
  });

  const startMandate = (title: string) =>
    ctx.owner.act('rules.propose-mandate', {
      title,
      rules: [{ ruling: 'allow', effects: ['notebook.write'], note: title }],
    });

  const opened = await startMandate('Track the harvest');

  invariant(opened.kind === 'done', `the first mandate ended ${opened.kind}`);

  for (let index = 1; index <= 50; index += 1) {
    const newer = await startMandate(`Record picking day ${index}`);

    invariant(newer.kind === 'done', `the newer mandate ended ${newer.kind}`);
  }

  const standing = await ctx.listStanding();

  const recent = new Set(standing.mandates.map((mandate) => mandate.mandate));

  const rules = await ctx.assistant.act('rules.list', {});

  invariant(rules.kind === 'done', `the full rule list ended ${rules.kind}`);

  const old = rules.value.find(
    (rule) => rule.mandateID === opened.value.mandate && !recent.has(rule.mandateID),
  );

  invariant(
    typeof old?.mandateID === 'string',
    'only the full rule list includes the older active mandate',
  );

  const ended = await ctx.assistant.act('rules.end-mandate', { mandate: old.mandateID });

  invariant(ended.kind === 'done', `ending the older mandate ended ${ended.kind}`);

  expect(ended.value).toStrictEqual({ retired: [old.rule], kept: [] });
});

test('it shows a mandate that waits with no ID yet, the proposal ID its card gave, title, state, expiry and rules in words', async () => {
  const ctx = await setupTest();

  const asked = await ctx.proposeWith({
    title: 'Evening notes',
    rules: [
      {
        ruling: 'allow',
        effects: ['notebook.write'],
        condition: 'now.getHours("Australia/Sydney") >= 17',
        note: 'only in the evening',
      },
    ],
  });

  invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

  const listed = await ctx.listStanding();

  expect(listed).toStrictEqual({
    mandates: [
      {
        mandate: null,
        proposal: asked.shortID,
        title: 'Evening notes',
        state: 'pending',
        expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
        rules: [
          {
            words: '**Allow** `notebook.write`, when its condition holds.',
            condition: {
              note: 'only in the evening',
              noteBy: 'nixie',
              words: 'the hour in Australia/Sydney is at or after 17',
              cel: 'now.getHours("Australia/Sydney") >= 17',
            },
          },
        ],
      },
    ],
    rules: [expect.objectContaining({ name: 'reads' })],
  });
});

test('it reads an active mandate as expired once its end passes', async () => {
  const ctx = await setupTest();

  await ctx.propose('Notes for an hour', '2031-03-03T01:00:00+00:00');
  await ctx.answer('approve');

  ctx.clock.advance(60 * 60 * 1000);

  const listed = await ctx.listStanding();

  expect(listed.mandates.map((mandate) => mandate.state)).toStrictEqual(['expired']);
});

test('it keeps the state and end of a mandate whose proposal a forget erased, lists its rules in force as standing rules, and never shows the title', async () => {
  const ctx = await setupTest();
  const asked = await ctx.propose('Secret notes', '2031-03-03T05:00:00+00:00');

  invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

  await ctx.answer('approve');
  await ctx.forgetAction(asked.actionID);

  const listed = await ctx.listStanding();

  expect(listed).toStrictEqual({
    mandates: [
      {
        mandate: expect.stringMatching(/^man_/u),
        proposal: asked.shortID,
        title: null,
        state: 'active',
        expiresAtMs: Date.parse('2031-03-03T05:00:00Z'),
        rules: [],
      },
    ],
    rules: [
      {
        rule: expect.stringMatching(/^rul_/u),
        name: 'mandate rule',
        ruling: 'allow',
        version: 1,
        body: {
          name: 'mandate rule',
          ruling: 'allow',
          effects: ['notebook.write'],
          expiresAtMs: expect.any(Number),
        },
        words: '**Allow** `notebook.write`, until 2031-03-03T16:00:00+11:00.',
      },
      {
        rule: expect.stringMatching(/^rul_/u),
        name: 'reads',
        ruling: 'allow',
        version: 1,
        body: { name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] },
        words: '**Allow** `rules.list-standing`.',
      },
    ],
  });
});

test("it lists another caller's mandate, and none of its rules as standing ones", async () => {
  const ctx = await setupTest();

  await ctx.proposeAsHelper('Helper notes');
  await ctx.answer('approve');

  const listed = await ctx.listStanding();

  expect({
    mandates: listed.mandates.map((mandate) => [mandate.title, mandate.state]),
    rules: listed.rules.map((rule) => rule.name),
  }).toStrictEqual({ mandates: [['Helper notes', 'active']], rules: ['reads'] });
});

test('it gives you the words with their marks, which the page draws', async () => {
  const ctx = await setupTest();
  const listed = await ctx.listAsYou();

  expect(listed.rules.map((rule) => rule.words)).toStrictEqual([
    '**Allow** `rules.list-standing`.',
  ]);
});

test('it lists the standing allow and ask rules that apply to the caller, and no deny rule or mandate rule', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'notes', ruling: 'allow', effects: ['notebook.write'] });
  await ctx.writeRule({ name: 'ask payments', ruling: 'ask', effects: ['wallet.pay'] });
  await ctx.writeRule({ name: 'no sharing', ruling: 'deny', effects: ['notebook.publish'] });

  await ctx.writeRule({
    name: 'helper tags',
    ruling: 'allow',
    effects: ['notebook.tag'],
    actors: ['helper'],
  });

  await ctx.propose('Notes today');
  await ctx.answer('approve');

  const listed = await ctx.listStanding();

  expect(listed.rules).toStrictEqual([
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'ask payments',
      ruling: 'ask',
      version: 1,
      body: { name: 'ask payments', ruling: 'ask', effects: ['wallet.pay'] },
      words: '**Ask** before `wallet.pay`.',
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'notes',
      ruling: 'allow',
      version: 1,
      body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      words: '**Allow** `notebook.write`.',
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'reads',
      ruling: 'allow',
      version: 1,
      body: { name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] },
      words: '**Allow** `rules.list-standing`.',
    },
  ]);
});

test('it leaves out a rule that counts only for a task or another cause than the call has', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'tools of a task',
    ruling: 'allow',
    effects: ['notebook.write'],
    cause: ['tasks.run'],
    subjects: [{ type: 'tasks.task', id: 'tidy' }],
  });

  await ctx.writeRule({ name: 'ask in tasks', ruling: 'ask', cause: ['tasks.run'] });

  const listed = await ctx.listStanding();

  expect(listed.rules.map((rule) => rule.name)).toStrictEqual(['reads']);
});

test('it lists a rule for the cause that the call has', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'ask in turns',
    ruling: 'ask',
    effects: ['notebook.write'],
    cause: ['rules.rule'],
  });

  const listed = await ctx.listStandingFor({ type: 'rules.rule', id: 'any' });

  expect(listed.rules.map((rule) => rule.name)).toStrictEqual(['ask in turns', 'reads']);
});

test("it gives the assistant its own note as nixie's once you restore the rule", async () => {
  const ctx = await setupTest();

  const written = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: {
      name: 'weekday notes',
      ruling: 'ask',
      effects: ['notebook.write'],
      condition: 'now.getDayOfWeek("UTC") == 1',
      note: 'only on Mondays',
    },
  });

  invariant(written.kind === 'asked', `the rule write ended ${written.kind}`);

  await ctx.answer('approve');
  await ctx.retireActiveRule('weekday notes');
  await ctx.restoreRule('weekday notes');

  const listed = await ctx.listStanding();

  expect(listed.rules.find((rule) => rule.name === 'weekday notes')?.condition?.noteBy).toBe(
    'nixie',
  );
});

test('it shows the note, the words and the CEL of a standing rule with a condition', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({
    name: 'weekday notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    condition: 'now.getDayOfWeek("UTC") == 1',
    note: 'only on Mondays',
  });

  const listed = await ctx.listStanding();

  expect(listed.rules).toStrictEqual([
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'weekday notes',
      ruling: 'allow',
      version: 1,
      body: {
        name: 'weekday notes',
        ruling: 'allow',
        effects: ['notebook.write'],
        condition: 'now.getDayOfWeek("UTC") == 1',
        note: 'only on Mondays',
      },
      words: '**Allow** `notebook.write`, when its condition holds.',
      condition: {
        note: 'only on Mondays',
        noteBy: 'you',
        words: 'the day of the week in UTC is Monday',
        cel: 'now.getDayOfWeek("UTC") == 1',
      },
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'reads',
      ruling: 'allow',
      version: 1,
      body: { name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] },
      words: '**Allow** `rules.list-standing`.',
    },
  ]);
});
