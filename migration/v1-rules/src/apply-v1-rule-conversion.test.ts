import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { changeInputSchema, createRules } from '@heynixie/rules';
import { z } from 'zod';
import { applyV1RuleConversion } from './apply-v1-rule-conversion.ts';
import type { RuleConversionSession } from './apply-v1-rule-conversion.ts';
import { convertV1Rules } from './convert-v1-rules.ts';
import { buildMockConversionContext } from './test-utils/build-mock-conversion-context.ts';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source.ts';
import type { V1RuleSource } from './types.ts';

interface MailTables {
  readonly mail_sent: { sent_id: string };
}

async function setupTest() {
  const kit = defineFeature<MailTables>()({ name: 'mail', subjects: {}, migrations: [] });

  const send = kit.operation({
    description: 'Sends a mail.',
    input: z.object({ to: z.string() }),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Send a mail to ${input.to}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const mail = kit.feature({ operations: { 'mail.send': send, 'mail.read': send } });

  const ruling = createRules({
    maxMandateHours: 24,
    grants: null,
    readZone: () => Promise.resolve('UTC'),
    consent: {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: [],
      leftOutOfOfferedRules: [],
      tapLevels: 'none',
      isPresent: () => false,
      latestWordWins: true,
      questionLimitMs: 60_000,
    },
  });

  const features = [ruling.feature, mail];

  const testHost = await startTestHost({
    features,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: ruling.policy,
    startMs: Date.UTC(2026, 11, 10),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'rules.change',
    'rules.list',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'mail.send',
  ]);

  const session: RuleConversionSession = {
    act: async (role, _operation, input) => {
      const change = changeInputSchema.parse(input);

      const result =
        role === 'owner'
          ? await owner.act('rules.change', change)
          : await assistant.act('rules.change', change);

      if (result.kind === 'done') {
        return { kind: 'done', value: result.value };
      }

      if (result.kind === 'asked') {
        return { kind: 'asked', questionShortID: result.shortID };
      }

      return { kind: 'invalid', detail: result.kind };
    },
  };

  const context = buildMockConversionContext({
    effects: new Map([
      ['mail.send', []],
      ['mail.read', []],
    ]),
  });

  return {
    convert: (source: V1RuleSource) =>
      applyV1RuleConversion(convertV1Rules(source, context), session),
    sendAsAssistant: (to: string) => assistant.act('mail.send', { to }),
    listRules: () => owner.act('rules.list', {}),
  };
}

test('it writes a deny as the owner and leaves an allow waiting as a question', async () => {
  const ctx = await setupTest();

  const report = await ctx.convert(
    buildMockV1RuleSource([
      { id: 'mail', outcome: 'allow', tools: ['mail.send'] },
      {
        id: 'no-bad-mail',
        outcome: 'deny',
        tools: ['mail.send'],
        checks: [{ arg: 'to', op: 'matches', value: '*@bad.example' }],
      },
    ]),
  );

  expect(report).toStrictEqual({
    applied: [
      {
        what: 'v1 rule no-bad-mail',
        detail:
          'approved by the owner in v1 on 2026-12-01, in the change change-no-bad-mail; check that each argument the checks read still has that name in v2',
      },
    ],
    pending: [{ what: 'v1 rule mail', detail: expect.stringMatching(/^waits as the question /u) }],
    unrepresentable: [],
  });
});

test('it lets a converted deny refuse the assistant while the allow still waits', async () => {
  const ctx = await setupTest();

  await ctx.convert(
    buildMockV1RuleSource([
      { id: 'mail', outcome: 'allow', tools: ['mail.send'] },
      {
        id: 'no-bad-mail',
        outcome: 'deny',
        tools: ['mail.send'],
        checks: [{ arg: 'to', op: 'matches', value: '*@bad.example' }],
      },
    ]),
  );

  const result = await ctx.sendAsAssistant('sam@bad.example');

  expect(result.kind).toBe('denied');
});

test('it applies no rule when a deny v2 cannot hold refuses the import', async () => {
  const ctx = await setupTest();

  const report = await ctx.convert(
    buildMockV1RuleSource([
      { id: 'no-outside', outcome: 'deny', sources: ['outside'] },
      { id: 'mail', outcome: 'allow', tools: ['mail.send'] },
    ]),
  );

  const listed = await ctx.listRules();

  expect(report).toStrictEqual({
    applied: [],
    pending: [],
    unrepresentable: [],
    refusals: [
      {
        code: 'rule-unconvertible',
        detail: expect.stringContaining("v1's deny rule no-outside can't be held in v2"),
      },
    ],
  });

  expect(listed).toMatchObject({ kind: 'done', value: [] });
});

test('it leaves an allow v1 recorded no authority for as a question that names no author', async () => {
  const ctx = await setupTest();

  const source = buildMockV1RuleSource([{ id: 'mail', outcome: 'allow', tools: ['mail.send'] }]);
  const changes = source.changes.map((change) => ({ ...change, changed_by: 'nixie' }));

  const report = await ctx.convert({ ...source, changes });

  expect(report).toStrictEqual({
    applied: [],
    pending: [
      {
        what: 'v1 rule mail',
        detail: expect.stringMatching(
          /^waits as the question \w+; in force in v1 since 2026-12-01, in the change change-mail, with no authority recorded; v1 recorded no authority for this rule\. The question lapses unanswered like any other, and the rule then stays unwritten; write it again in the app\. Find it in the stopped v1 source's rules table by rule_id mail, and its text in rule_versions by that row's rule_hash\.$/u,
        ),
      },
    ],
    unrepresentable: [],
  });
});

test.each([
  ['as v1 listed them', ['b-allow', 'a-deny']],
  ['in the other order', ['a-deny', 'b-allow']],
] as const)(
  'it reaches the same rules whatever order v1 held them in: %s',
  async (_title, order) => {
    const ctx = await setupTest();

    const byID = {
      'a-deny': { id: 'a-deny', outcome: 'deny', tools: ['mail.send'] },
      'b-allow': { id: 'b-allow', outcome: 'allow', tools: ['mail.send'] },
    };

    const report = await ctx.convert(buildMockV1RuleSource(order.map((id) => byID[id])));

    expect({
      applied: report.applied,
      pending: report.pending.map((item) => item.what),
    }).toStrictEqual({
      applied: [
        {
          what: 'v1 rule a-deny',
          detail: 'approved by the owner in v1 on 2026-12-01, in the change change-a-deny',
        },
      ],
      pending: ['v1 rule b-allow'],
    });
  },
);

test('it keeps the v1 origin on a deny v1 recorded no authority for, in the manifest and in the rule', async () => {
  const ctx = await setupTest();

  const source = buildMockV1RuleSource([
    { id: 'no-mail', outcome: 'deny', tools: ['mail.send'], note: 'Keep mail quiet.' },
  ]);

  const changes = source.changes.map((change) => ({ ...change, changed_by: 'nixie' }));

  const report = await ctx.convert({ ...source, changes });
  const listed = await ctx.listRules();

  expect(report.applied).toStrictEqual([
    {
      what: 'v1 rule no-mail',
      detail:
        'in force in v1 since 2026-12-01, in the change change-no-mail, with no authority recorded; v1 recorded no authority for this rule',
    },
  ]);

  expect(listed).toMatchObject({
    kind: 'done',
    value: [
      {
        body: {
          name: 'no-mail',
          note: 'Keep mail quiet. Imported from v1, which recorded no authority for this rule; nobody approved it in this install.',
        },
      },
    ],
  });
});
