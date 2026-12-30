import { expect, test } from 'bun:test';
import type { RulesRuling } from '../match/pick-ruling.ts';
import {
  buildMockAnswerCheck,
  buildMockAttemptCheck,
  buildMockPolicyInput,
} from '../test-utils/build-mock-policy-input.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { pickConsent } from './pick-consent.ts';
import type { ConsentFacts } from './pick-consent.ts';
import type { ConsentOptions } from './types.ts';

function setupTest() {
  return {
    pick: (
      facts: Pick<ConsentFacts, 'input'> & Partial<ConsentFacts>,
      overrides: Partial<ConsentOptions> = {},
    ) =>
      pickConsent(
        {
          you: 'owner',
          widensAccess: 'ask',
          widenByRule: [],
          alwaysAsk: [],
          neverAsk: [],
          neverStanding: [],
          leftOutOfOfferedRules: [],
          tapLevels: {},
          isPresent: (presence, level) =>
            presence.evidence === 'every-time' || presence.evidence === level,
          latestWordWins: true,
          questionLimitMs: 60_000,
          ...overrides,
        },
        {
          uses: [],
          resolveArguments: () => null,
          names: new Map(),
          callers: {
            agents: [
              {
                id: 'agn_4t9q',
                agentID: 'agent-aster',
                actorID: 'assistant',
                name: 'Aster',
                state: 'active',
              },
            ],
            system: [],
          },
          ruleRuling: () => ({ kind: 'ask', text: 'no rule allows it', credits: [] }),
          ...facts,
        },
      ),
  };
}

test('it allows your own action that widens nothing, without asking the rules', () => {
  const ctx = setupTest();
  const input = buildMockPolicyInput({ actor: { id: 'owner', label: 'you' } });

  const result = ctx.pick({
    input,
    resolveArguments: () => {
      throw new Error('an owner action needs no operation listing');
    },
  });

  expect(result).toStrictEqual({
    kind: 'allow',
    reason: { text: 'you acted', credits: [] },
  });
});

test('it asks outside the agent’s places without an allow, even for a read that normally never asks', () => {
  const ctx = setupTest();
  const input = buildMockPolicyInput({ contentArgs: [] });

  const result = ctx.pick(
    { input, outsidePlaces: true, isOfferApplicable: () => false },
    { neverAsk: [input.operation] },
  );

  expect(result).toStrictEqual({
    kind: 'ask',
    expiresAtMs: input.atMs + 60_000,
    reason: {
      text: "it reaches outside the agent's places",
      credits: [],
      detail: { answerTakes: 'none' },
    },
  });
});

test('it accepts an action-specific approval outside the agent’s place scope', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    check: buildMockAnswerCheck({ id: 'owner', label: 'you' }),
  });

  const result = ctx.pick({
    input,
    outsidePlaces: true,
    ruleRuling: () => ({ kind: 'allow', text: 'The destination is allowed', credits: [] }),
  });

  expect(result.kind).toBe('allow');
});

test.each([
  ['allows with a recent tap', 'recent', {}, 'allow'],
  ['allows with a fresh tap', 'every-time', {}, 'allow'],
  [
    'refuses with a recent tap when its level is every-time',
    'recent',
    { 'notebook.write': 'every-time' },
    'deny',
  ],
  ['allows with no tap when its level is none', null, { 'notebook.write': 'none' }, 'allow'],
  ['allows with no tap when nixie can take none', null, 'none', 'allow'],
] as const)('it %s your own action that widens access', (_title, evidence, tapLevels, kind) => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
    presence: evidence === null ? null : { transport: 'push', evidence },
  });

  expect(ctx.pick({ input }, { tapLevels }).kind).toBe(kind);
});

test('it refuses your own untapped widening in a way that a tap may lift, naming the tap', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  expect(ctx.pick({ input })).toStrictEqual({
    kind: 'deny',
    canRetry: true,
    reason: { text: 'it needs a recent passkey tap', credits: [], detail: { level: 'recent' } },
  });
});

test('it refuses your untapped press of an answer by the tap of the action it lets run', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    operation: 'kernel.answer',
    effects: ['kernel.answer'],
    answers: { operation: 'wallet.pay', effects: ['vault.open-locked'] },
  });

  expect(ctx.pick({ input }, { tapLevels: { 'vault.open-locked': 'every-time' } })).toStrictEqual({
    kind: 'deny',
    canRetry: true,
    reason: { text: 'it needs a fresh passkey tap', credits: [], detail: { level: 'every-time' } },
  });
});

test.each(['reject', 'later', 'happened', 'drop'])(
  'it asks no tap of your answer %s, which lets nothing run, whatever its name and impact take',
  (choice) => {
    const ctx = setupTest();

    const input = buildMockPolicyInput({
      actor: { id: 'owner', label: 'you' },
      operation: 'kernel.answer',
      effects: ['kernel.answer'],
      input: { choice },
      impact: {
        changesData: true,
        undoable: false,
        destinations: [],
        contacts: [],
        widensAccess: true,
      },
    });

    expect(ctx.pick({ input }, { tapLevels: { 'kernel.answer': 'every-time' } })).toStrictEqual({
      kind: 'allow',
      reason: { text: 'you acted', credits: [] },
    });
  },
);

test('it asks no tap of a later attempt of your own action, which carries none', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    check: buildMockAttemptCheck(null),
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  expect(ctx.pick({ input }).kind).toBe('allow');
});

test('it asks about an action of the assistant that widens access, whatever the rules say', () => {
  const ctx = setupTest();
  const allow = buildMockStoredRule({ name: 'all', ruling: 'allow' });

  const input = buildMockPolicyInput({
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  expect(
    ctx.pick({
      input,
      ruleRuling: () => ({ kind: 'allow', text: 'the rule all allows it', credits: [allow] }),
    }),
  ).toStrictEqual({
    kind: 'ask',
    reason: {
      text: 'it widens access, so it always asks',
      credits: [],
      detail: { answerTakes: 'recent' },
    },
    expiresAtMs: Date.UTC(2031, 2, 3) + 60_000,
  });
});

test('it leaves a widening of the assistant to the rules when the config says so', () => {
  const ctx = setupTest();
  const allow = buildMockStoredRule({ name: 'all', ruling: 'allow' });

  const input = buildMockPolicyInput({
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  const ruling = ctx.pick(
    {
      input,
      ruleRuling: () => ({ kind: 'allow', text: 'the rule all allows it', credits: [allow] }),
    },
    { widensAccess: 'by-rule' },
  );

  expect(ruling.kind).toBe('allow');
});

test.each([
  ['notebook.write', 600_000],
  ['notebook.read', 60_000],
] as const)(
  'it gives a question about %s the wait its operation names, or the default',
  (operation, limitMs) => {
    const ctx = setupTest();

    const ruling = ctx.pick(
      {
        input: buildMockPolicyInput({ operation }),
        ruleRuling: () => ({ kind: 'ask', text: 'the rule notes asks', credits: [] }),
      },
      { questionLimitByOperationMs: { 'notebook.write': 600_000 } },
    );

    expect(ruling).toMatchObject({ kind: 'ask', expiresAtMs: Date.UTC(2031, 2, 3) + limitMs });
  },
);

test.each(['allow', 'ask', 'deny'] as const)(
  'it gives the %s of the rules to an action of the assistant, crediting each rule version',
  (kind) => {
    const ctx = setupTest();
    const rule = buildMockStoredRule({ name: 'notes', ruling: kind }, { version: 4 });
    const ruled: RulesRuling = { kind, text: 'the rule notes decides', credits: [rule] };

    const ruling = ctx.pick({
      input: buildMockPolicyInput(),
      ruleRuling: () => ruled,
    });

    expect({ kind: ruling.kind, credits: ruling.reason.credits }).toStrictEqual({
      kind,
      credits: [{ item: { type: 'rules.rule', id: 'notes' }, version: 4 }],
    });
  },
);

test('it gives an ask rule that held the action and the effects in the detail, and offers no rule', () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'ask-notes', ruling: 'ask' });

  const ruling = ctx.pick({
    input: buildMockPolicyInput(),
    ruleRuling: () => ({
      kind: 'ask',
      text: 'the rule ask-notes asks before notebook.write',
      credits: [rule],
      held: { by: 'ask-rule', rule: 'ask-notes' },
    }),
  });

  expect(ruling).toStrictEqual({
    kind: 'ask',
    reason: {
      text: 'the rule ask-notes asks before notebook.write',
      credits: [{ item: { type: 'rules.rule', id: 'ask-notes' }, version: 1 }],
      detail: {
        answerTakes: 'none',
        held: { by: 'ask-rule', rule: 'ask-notes', effects: ['notebook.write'] },
      },
    },
    expiresAtMs: Date.UTC(2031, 2, 3) + 60_000,
  });
});

test('it gives the hold of no matching rule beside the rule that would allow the action', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ contentArgs: [] }),
    ruleRuling: () => ({
      kind: 'ask',
      text: 'no rule allows notebook.write',
      credits: [],
      held: { by: 'no-rule' },
    }),
  });

  expect(ruling.reason.detail).toStrictEqual({
    answerTakes: 'none',
    held: { by: 'no-rule', effects: ['notebook.write'] },
    always: {
      name: expect.any(String),
      ruling: 'allow',
      effects: ['notebook.write'],
      agents: ['agn_4t9q'],
      checks: [{ arg: 'title', op: 'eq', value: 'groceries' }],
      impact: { destinations: 'none' },
    },
    alwaysWords: expect.any(String),
  });
});

test('it offers the rule for an agent by its ID, and names the agent in the words', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ contentArgs: [] }),
    ruleRuling: () => ({ kind: 'ask', text: 'no rule allows notebook.write', credits: [] }),
  });

  expect(ruling.reason.detail).toMatchObject({
    always: { agents: ['agn_4t9q'] },
    alwaysWords:
      '**Allow** `notebook.write` when it reaches no place outside nixie, the agent is `Aster` and `title` is `groceries`.',
  });
});

test('it offers no rule for an actor that a rule cannot name', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ actor: { id: 'stranger', label: 'a stranger' } }),
    ruleRuling: () => ({ kind: 'ask', text: 'no rule allows notebook.write', credits: [] }),
  });

  expect(ruling.reason.detail).toStrictEqual({ answerTakes: 'none' });
});

test.each([
  ['refuses', 'deny', { kind: 'deny' }],
  ['asks about', 'ask', { kind: 'ask' }],
] as const)(
  'it carries each failed condition in the detail when it %s the action',
  (_title, kind, expected) => {
    const ctx = setupTest();
    const rule = buildMockStoredRule({ name: 'notes', ruling: kind });

    const conditionErrors = [
      { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
    ] as const;

    const ruling = ctx.pick({
      input: buildMockPolicyInput(),
      ruleRuling: () => ({
        kind,
        text: 'the rule notes decides',
        credits: [rule],
        conditionErrors,
      }),
    });

    expect(ruling).toMatchObject({ ...expected, reason: { detail: { conditionErrors } } });
  },
);

test('it still offers the rule when an allow rule matched but its condition failed', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ contentArgs: [] }),
    ruleRuling: () => ({
      kind: 'ask',
      text: 'no rule allows notebook.write',
      credits: [],
      conditionErrors: [
        { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
      ],
    }),
  });

  expect(ruling.reason.detail).toContainKeys(['always', 'alwaysWords', 'conditionErrors']);
});

test('it carries a failed condition when a widening asks whatever the rules say', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({
      impact: {
        changesData: true,
        undoable: false,
        destinations: [],
        contacts: [],
        widensAccess: true,
      },
    }),
    ruleRuling: () => ({
      kind: 'ask',
      text: 'no rule allows notebook.write',
      credits: [],
      conditionErrors: [
        { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
      ],
    }),
  });

  expect(ruling.reason).toStrictEqual({
    text: 'it widens access, so it always asks',
    credits: [],
    detail: {
      answerTakes: 'recent',
      conditionErrors: [
        { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
      ],
    },
  });
});

test.each([
  ['allows your answer to a widening with a recent tap', 'owner', 'recent', 'allow'],
  ['refuses your answer to a widening with no tap', 'owner', null, 'deny'],
  [
    'allows the answer of another actor to a widening with a recent tap',
    'partner',
    'recent',
    'allow',
  ],
  ['refuses the answer of another actor to a widening with no tap', 'partner', null, 'deny'],
] as const)('it %s', (_title, answererID, evidence, kind) => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    check: {
      ...buildMockAnswerCheck({ id: answererID, label: answererID }),
      presence: evidence === null ? null : { transport: 'push', evidence },
    },
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  expect(ctx.pick({ input }).kind).toBe(kind);
});

test.each([
  ['takes the approval of an actor listed for it as a recent tap', 'recent', 'host', 'allow'],
  ['never takes the approval of a listed actor as a fresh tap', 'every-time', 'host', 'deny'],
  ['takes no recent tap from an actor that is not listed', 'recent', 'partner', 'deny'],
] as const)('it %s', (_title, level, answererID, kind) => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    operation: 'desk.unlock',
    effects: ['desk.unlock'],
    check: { ...buildMockAnswerCheck({ id: answererID, label: answererID }), presence: null },
  });

  const ruling = ctx.pick(
    { input },
    { tapLevels: { 'desk.unlock': level }, recentWithoutTap: ['host'] },
  );

  expect(ruling.kind).toBe(kind);
});

test.each([
  ['a deny written after the answer refuses an attempt', buildMockAttemptCheck(9), 'deny', 'deny'],
  ['an ask written after the answer allows an attempt', buildMockAttemptCheck(9), 'ask', 'allow'],
  [
    'a deny written after the answer refuses the action',
    buildMockAnswerCheck({ id: 'owner', label: 'you' }),
    'deny',
    'deny',
  ],
  [
    'an ask written after the answer allows the action',
    buildMockAnswerCheck({ id: 'owner', label: 'you' }),
    'ask',
    'allow',
  ],
] as const)('it lets the latest word win after an answer: %s', (_title, check, kind, expected) => {
  const ctx = setupTest();
  const asked: (number | null)[] = [];
  const rule = buildMockStoredRule({ name: 'later', ruling: kind });

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ check }),
    ruleRuling: (latestAfterSeq) => {
      asked.push(latestAfterSeq);

      return { kind, text: 'the rule later decides', credits: [rule] };
    },
  });

  expect({ kind: ruling.kind, asked }).toStrictEqual({ kind: expected, asked: [9] });
});

test('it asks the rules again about an attempt that no answer let through', () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'ask-notes', ruling: 'ask' });

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ check: buildMockAttemptCheck(null) }),
    ruleRuling: () => ({ kind: 'ask', text: 'the rule ask-notes asks', credits: [rule] }),
  });

  expect(ruling.kind).toBe('ask');
});

test('it refuses a widening of the assistant that a deny rule matches, before asking about the widening', () => {
  const ctx = setupTest();
  const deny = buildMockStoredRule({ name: 'no sharing', ruling: 'deny' }, { version: 2 });

  const input = buildMockPolicyInput({
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  expect(
    ctx.pick({
      input,
      ruleRuling: () => ({ kind: 'deny', text: 'the rule no sharing refuses it', credits: [deny] }),
    }),
  ).toStrictEqual({
    kind: 'deny',
    reason: {
      text: 'the rule no sharing refuses it',
      credits: [{ item: { type: 'rules.rule', id: 'no sharing' }, version: 2 }],
    },
  });
});

test('it lets an answer pass a deny that was there when the card asked, when the latest word does not win', () => {
  const ctx = setupTest();
  const deny = buildMockStoredRule({ name: 'older', ruling: 'deny' });

  const ruling = ctx.pick(
    {
      input: buildMockPolicyInput({ check: buildMockAnswerCheck({ id: 'owner', label: 'you' }) }),
      ruleRuling: (latestAfterSeq) =>
        latestAfterSeq === null
          ? {
              kind: 'ask',
              text: "the rule older can't be checked",
              credits: [deny],
              conditionErrors: [{ rule: 'older', ruling: 'deny', code: 'no_such_key' }],
            }
          : { kind: 'ask', text: 'no rule allows it', credits: [] },
    },
    { latestWordWins: false },
  );

  expect(ruling.kind).toBe('allow');
});

test('it refuses an attempt after an answer when any deny matches and the latest word does not win', () => {
  const ctx = setupTest();
  const asked: (number | null)[] = [];
  const deny = buildMockStoredRule({ name: 'older', ruling: 'deny' });
  const check = buildMockAttemptCheck(Date.UTC(2031, 2, 2));

  const ruling = ctx.pick(
    {
      input: buildMockPolicyInput({ check }),
      ruleRuling: (latestAfterMs) => {
        asked.push(latestAfterMs);

        return { kind: 'deny', text: 'the rule older refuses it', credits: [deny] };
      },
    },
    { latestWordWins: false },
  );

  expect({ kind: ruling.kind, asked }).toStrictEqual({ kind: 'deny', asked: [null] });
});

test.each([
  [
    'lets the rules allow the operation set for the actor',
    {
      actorID: 'system/host',
      operation: 'devices.issue-operator-code',
      ruled: 'allow',
      kind: 'allow',
    },
  ],
  [
    'lets a deny refuse the operation set for the actor',
    {
      actorID: 'system/host',
      operation: 'devices.issue-operator-code',
      ruled: 'deny',
      kind: 'deny',
    },
  ],
  [
    'asks about another widening of the same actor',
    { actorID: 'system/host', operation: 'devices.revoke-all', ruled: 'allow', kind: 'ask' },
  ],
  [
    'asks when sign-in widens with the same operation',
    {
      actorID: 'system/sign-in',
      operation: 'devices.issue-operator-code',
      ruled: 'allow',
      kind: 'ask',
    },
  ],
  [
    'asks when the assistant widens with the same operation',
    { actorID: 'assistant', operation: 'devices.issue-operator-code', ruled: 'allow', kind: 'ask' },
  ],
] as const)('it %s to widen by rule', (_title, row) => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'host codes', ruling: row.ruled });

  const input = buildMockPolicyInput({
    actor: { id: row.actorID, label: row.actorID },
    operation: row.operation,
    impact: {
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: true,
    },
  });

  const ruling = ctx.pick(
    {
      input,
      ruleRuling: () => ({ kind: row.ruled, text: 'the rule host codes decides', credits: [rule] }),
    },
    {
      widenByRule: [
        {
          actorID: 'system/host',
          operations: ['devices.issue-operator-code'],
        },
      ],
    },
  );

  expect(ruling.kind).toBe(row.kind);
});

test.each(['allow', 'ask', 'deny'] as const)(
  "it gives work with no action the rules' own %s, with no offer, tap or end",
  (ruled) => {
    const ctx = setupTest();
    const rule = buildMockStoredRule({ name: 'mailbox', ruling: ruled });

    const input = buildMockPolicyInput({
      check: { kind: 'reach', work: 'mail.poll' },
      actor: { id: 'system/mail', label: 'mail' },
      operation: 'mail.poll',
      effects: ['mail.poll'],
    });

    const ruling = ctx.pick({
      input,
      ruleRuling: () => ({ kind: ruled, text: 'the rule mailbox decides', credits: [rule] }),
    });

    expect(ruling).toStrictEqual({
      kind: ruled,
      reason: {
        text: 'the rule mailbox decides',
        credits: [{ item: rule.item, version: rule.version }],
      },
    });
  },
);

test('it refuses a later attempt when a deny changed since the answer and cannot be checked', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'never blocked',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] },
  });

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ check: buildMockAttemptCheck(5) }),
    ruleRuling: () => ({
      kind: 'ask',
      text: "the rule never blocked may decide it, and can't be checked",
      credits: [rule],
      conditionErrors: [{ rule: 'never blocked', ruling: 'deny', code: 'place_list_unreadable' }],
    }),
  });

  expect(ruling).toMatchObject({
    kind: 'deny',
    reason: { text: "the rule never blocked may decide it, and can't be checked" },
  });
});

test('it lets a read that never asks run under a rule that asks', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    operation: 'garden.read-beds',
    effects: [],
    impact: {
      changesData: false,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
  });

  expect(ctx.pick({ input }, { neverAsk: ['garden.read-beds'] })).toStrictEqual({
    kind: 'allow',
    reason: {
      text: 'nixie never asks before garden.read-beds, and no rule refuses it',
      credits: [],
    },
  });
});

test('it still asks about another operation whose effect has the name of a read that never asks', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    operation: 'garden.open-gate',
    effects: ['garden.read-beds'],
    impact: {
      changesData: false,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
  });

  expect(ctx.pick({ input }, { neverAsk: ['garden.read-beds'] }).kind).toBe('ask');
});

test('it asks about an operation that is on both the list of what always asks and of what never does', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    operation: 'garden.read-beds',
    effects: [],
    impact: {
      changesData: false,
      undoable: true,
      destinations: [],
      contacts: [],
      widensAccess: false,
    },
  });

  expect(
    ctx.pick({ input }, { alwaysAsk: ['garden.read-beds'], neverAsk: ['garden.read-beds'] }).kind,
  ).toBe('ask');
});
