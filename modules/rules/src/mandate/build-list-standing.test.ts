import { expect, test } from 'bun:test';
import { listOperations } from '@heynixie/kernel';
import type { ShortIDs } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createRules } from '../create-rules.ts';
import type { RuleBody } from '../types.ts';

async function setupTest() {
  const rules = createRules({ maxMandateHours: 24 });
  const features = [rules.feature] as const;
  const started: { shortIDs: ShortIDs | null } = { shortIDs: null };

  const testHost = await startTestHost({
    features,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'helper', label: 'a helper' },
    ],
    policy: rules.policy({
      you: 'owner',
      readZone: () => 'Australia/Sydney',
      operations: () => listOperations(features, []),
      readShortID: (subject, wired) => {
        invariant(started.shortIDs !== null, 'the policy ran before the host started');

        return started.shortIDs.readShortID(subject, wired);
      },
      isBrought: () => false,
      isFreshTap: () => false,
      widensAccess: 'ask',
      widenByRule: [],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 7 * 24 * 60 * 60 * 1000,
    }),

    // 11:00 in Sydney, so the next midnight there is 13:00 UTC
    startMs: Date.UTC(2031, 2, 3),
  });

  started.shortIDs = testHost.host.shortIDs;

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.answer',
    'kernel.forget',
    'kernel.questions',
    'rules.change',
    'rules.list',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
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
    clock: testHost.clock,
    runDue: () => testHost.runWorker('kernel.due'),
    answer,
    propose: (title: string, expires?: string) =>
      assistant.act('rules.propose-mandate', {
        title,
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        ...(expires === undefined ? {} : { expires }),
      }),
    proposeAsHelper: (title: string) =>
      helper.act('rules.propose-mandate', {
        title,
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      }),
    proposeWith: (input: Record<string, unknown>) =>
      assistant.actUnchecked('rules.propose-mandate', input),
    writeRule: (body: RuleBody) => owner.act('rules.change', { kind: 'write', body }),
    retireRule: async (name: string) => {
      const listed = await owner.act('rules.list', {});

      invariant(listed.kind === 'done', 'you can list the rules');

      const rule = listed.value.find((listedRule) => listedRule.body?.name === name);

      invariant(rule !== undefined, `no rule is named ${name}`);

      await owner.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },
    forgetAction: async (actionID: string) => {
      const forgotten = await owner.act('kernel.forget', {
        subject: { type: 'kernel.action', id: actionID },
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);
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
  await ctx.retireRule('Ended one');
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

test('it shows a mandate by its ID, the proposal ID its card gave, title, state, expiry and rules in words', async () => {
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
        mandate: expect.stringMatching(/^act_/u),
        proposal: asked.shortID,
        title: 'Evening notes',
        state: 'pending',
        expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
        rules: [
          {
            words: '**Allow** `notebook.write`, when its condition holds.',
            condition: {
              note: 'only in the evening',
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

test('it keeps the state and end of a mandate whose proposal a forget erased, lists its rules in force as standing rules with no name, and never shows the title', async () => {
  const ctx = await setupTest();
  const asked = await ctx.propose('Secret notes', '2031-03-03T05:00:00+00:00');

  invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);

  await ctx.answer('approve');
  await ctx.forgetAction(asked.actionID);

  const listed = await ctx.listStanding();

  expect(listed).toStrictEqual({
    mandates: [
      {
        mandate: expect.stringMatching(/^act_/u),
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
        ruling: 'allow',
        words: '**Allow** `notebook.write`, until 2031-03-03T16:00:00+11:00.',
      },
      {
        rule: expect.stringMatching(/^rul_/u),
        name: 'reads',
        ruling: 'allow',
        words: '**Allow** `rules.list-standing`.',
      },
    ],
  });
});

test("it leaves out another caller's mandates", async () => {
  const ctx = await setupTest();

  await ctx.proposeAsHelper('Helper notes');

  const listed = await ctx.listStanding();

  expect(listed.mandates).toStrictEqual([]);
});

test("it lists a rule of another caller's mandate that applies to the caller as a standing rule", async () => {
  const ctx = await setupTest();

  await ctx.proposeAsHelper('Helper notes');
  await ctx.answer('approve');

  const listed = await ctx.listStanding();

  expect(listed.rules).toStrictEqual([
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'Helper notes',
      ruling: 'allow',
      words: expect.stringMatching(/^\*\*Allow\*\* `notebook\.write`, until /u),
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'reads',
      ruling: 'allow',
      words: '**Allow** `rules.list-standing`.',
    },
  ]);
});

test('it lists a rule still in force as a standing rule once you retire the rest of its mandate', async () => {
  const ctx = await setupTest();

  await ctx.proposeWith({
    title: 'Two notes',
    rules: [
      { ruling: 'allow', effects: ['notebook.write'] },
      { ruling: 'allow', effects: ['notebook.tag'] },
    ],
  });

  await ctx.answer('approve');
  await ctx.retireRule('Two notes');

  const listed = await ctx.listStanding();

  expect({
    states: listed.mandates.map((mandate) => mandate.state),
    rules: listed.rules.map((rule) => rule.name),
  }).toStrictEqual({ states: ['ended'], rules: ['Two notes', 'reads'] });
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
      words: '**Ask** before `wallet.pay`.',
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'notes',
      ruling: 'allow',
      words: '**Allow** `notebook.write`.',
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'reads',
      ruling: 'allow',
      words: '**Allow** `rules.list-standing`.',
    },
  ]);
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
      words: '**Allow** `notebook.write`, when its condition holds.',
      condition: {
        note: 'only on Mondays',
        words: 'the day of the week in UTC is Monday',
        cel: 'now.getDayOfWeek("UTC") == 1',
      },
    },
    {
      rule: expect.stringMatching(/^rul_/u),
      name: 'reads',
      ruling: 'allow',
      words: '**Allow** `rules.list-standing`.',
    },
  ]);
});
