import { expect, test } from 'bun:test';
import type { RulesRuling } from '../match/pick-ruling.ts';
import {
  buildMockAnswerCheck,
  buildMockAttemptCheck,
  buildMockPolicyInput,
} from '../test-utils/build-mock-policy-input.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { pickConsent } from './pick-consent.ts';
import type { ConsentConfig, ConsentFacts } from './pick-consent.ts';

function setupTest() {
  return {
    pick: (
      facts: Omit<ConsentFacts, 'uses' | 'isBrought'> & Partial<ConsentFacts>,
      overrides: Partial<ConsentConfig> = {},
    ) =>
      pickConsent(
        {
          you: 'owner',
          widensAccess: 'ask',
          widenByRule: [],
          presence: 'tap-to-widen',
          latestWordWins: true,
          questionLimitMs: 60_000,
          ...overrides,
        },
        { uses: [], isBrought: false, ...facts },
      ),
  };
}

test('it allows your own action that widens nothing, without asking the rules', () => {
  const ctx = setupTest();
  const input = buildMockPolicyInput({ actor: { id: 'owner', label: 'you' } });

  expect(
    ctx.pick({ input, isTapped: false, isAnswerTapped: false, ruleRuling: () => null }),
  ).toStrictEqual({ kind: 'allow', reason: { text: 'you acted', credits: [] } });
});

test.each([
  ['allows with a fresh tap', true, 'tap-to-widen', 'allow'],
  ['allows when presence is off', false, 'none', 'allow'],
] as const)('it %s your own action that widens access', (_title, isTapped, presence, kind) => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  const ruling = ctx.pick(
    { input, isTapped, isAnswerTapped: false, ruleRuling: () => null },
    { presence },
  );

  expect(ruling.kind).toBe(kind);
});

test('it refuses your own untapped widening, naming presence in the detail', () => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    actor: { id: 'owner', label: 'you' },
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  expect(
    ctx.pick({ input, isTapped: false, isAnswerTapped: false, ruleRuling: () => null }),
  ).toStrictEqual({
    kind: 'deny',
    reason: {
      text: 'it widens access, so it needs a fresh passkey tap',
      credits: [],
      detail: { needs: 'presence', level: 'fresh' },
    },
  });
});

test('it asks about an action of the assistant that widens access, whatever the rules say', () => {
  const ctx = setupTest();
  const allow = buildMockStoredRule({ name: 'all', ruling: 'allow' });

  const input = buildMockPolicyInput({
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  expect(
    ctx.pick({
      input,
      isTapped: false,
      isAnswerTapped: false,
      ruleRuling: () => ({ kind: 'allow', text: 'the rule all allows it', credits: [allow] }),
    }),
  ).toStrictEqual({
    kind: 'ask',
    reason: { text: 'it widens access, so it always asks', credits: [] },
    expiresAtMs: Date.UTC(2031, 2, 3) + 60_000,
  });
});

test('it leaves a widening of the assistant to the rules when the config says so', () => {
  const ctx = setupTest();
  const allow = buildMockStoredRule({ name: 'all', ruling: 'allow' });

  const input = buildMockPolicyInput({
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  const ruling = ctx.pick(
    {
      input,
      isTapped: false,
      isAnswerTapped: false,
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
        isTapped: false,
        isAnswerTapped: false,
        ruleRuling: () => ({ kind: 'ask', text: 'the rule notes asks', credits: [] }),
      },
      { questionLimitByOperationMs: { 'notebook.write': 600_000 } },
    );

    expect(ruling).toMatchObject({ kind: 'ask', expiresAtMs: Date.UTC(2031, 2, 3) + limitMs });
  },
);

test('it asks about every action of the assistant until the rules read the installed effects', () => {
  const ctx = setupTest();

  expect(
    ctx.pick({
      input: buildMockPolicyInput(),
      isTapped: false,
      isAnswerTapped: false,
      ruleRuling: () => null,
    }),
  ).toStrictEqual({
    kind: 'ask',
    reason: { text: 'the rules have not read the installed effects yet', credits: [] },
    expiresAtMs: Date.UTC(2031, 2, 3) + 60_000,
  });
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it gives the %s of the rules to an action of the assistant, crediting each rule version',
  (kind) => {
    const ctx = setupTest();
    const rule = buildMockStoredRule({ name: 'notes', ruling: kind }, { version: 4 });
    const ruled: RulesRuling = { kind, text: 'the rule notes decides', credits: [rule] };

    const ruling = ctx.pick({
      input: buildMockPolicyInput(),
      isTapped: false,
      isAnswerTapped: false,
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
    isTapped: false,
    isAnswerTapped: false,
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
      detail: { held: { by: 'ask-rule', rule: 'ask-notes', effects: ['notebook.write'] } },
    },
    expiresAtMs: Date.UTC(2031, 2, 3) + 60_000,
  });
});

test('it gives the hold of no matching rule beside the rule that would allow the action', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ contentArgs: [] }),
    isTapped: false,
    isAnswerTapped: false,
    ruleRuling: () => ({
      kind: 'ask',
      text: 'no rule allows notebook.write',
      credits: [],
      held: { by: 'no-rule' },
    }),
  });

  expect(ruling.reason.detail).toStrictEqual({
    held: { by: 'no-rule', effects: ['notebook.write'] },
    always: {
      name: expect.any(String),
      ruling: 'allow',
      effects: ['notebook.write'],
      actors: ['assistant'],
      checks: [{ arg: 'title', op: 'eq', value: 'groceries' }],
      impact: { destinations: 'none' },
    },
    alwaysWords: expect.any(String),
  });
});

test('it words the offered rule with the label of the actor, and keeps the ID in the rule', () => {
  const ctx = setupTest();

  const ruling = ctx.pick({
    input: buildMockPolicyInput({
      actor: { id: '6f1c2d3e-0000-4000-8000-000000000001', label: 'the assistant' },
      contentArgs: [],
    }),
    isTapped: false,
    isAnswerTapped: false,
    ruleRuling: () => ({ kind: 'ask', text: 'no rule allows notebook.write', credits: [] }),
  });

  expect(ruling.reason.detail).toMatchObject({
    always: { actors: ['6f1c2d3e-0000-4000-8000-000000000001'] },
    alwaysWords:
      '**Allow** `notebook.write` when it reaches no place outside nixie, the actor is `the assistant` and `title` is `groceries`.',
  });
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
      isTapped: false,
      isAnswerTapped: false,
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
    isTapped: false,
    isAnswerTapped: false,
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
      impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
    }),
    isTapped: false,
    isAnswerTapped: false,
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
      conditionErrors: [
        { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'season' },
      ],
    },
  });
});

test.each([
  ['allows your answer to a widening with a fresh tap', 'owner', true, 'allow'],
  ['refuses your answer to a widening with no fresh tap', 'owner', false, 'deny'],
  ['allows the answer of another actor to a widening with a fresh tap', 'partner', true, 'allow'],
  ['refuses the answer of another actor to a widening with no fresh tap', 'partner', false, 'deny'],
] as const)('it %s', (_title, answererID, isAnswerTapped, kind) => {
  const ctx = setupTest();

  const input = buildMockPolicyInput({
    check: buildMockAnswerCheck({ id: answererID, label: answererID }),
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  const ruling = ctx.pick({ input, isTapped: false, isAnswerTapped, ruleRuling: () => null });

  expect(ruling.kind).toBe(kind);
});

test.each([
  ['a deny written after the answer refuses it', 'deny', 'deny'],
  ['an ask written after the answer leaves it allowed', 'ask', 'allow'],
] as const)(
  'it lets the latest word win on an attempt after an answer: %s',
  (_title, kind, expected) => {
    const ctx = setupTest();
    const answeredAtMs = Date.UTC(2031, 2, 2);
    const asked: (number | null)[] = [];
    const rule = buildMockStoredRule({ name: 'later', ruling: kind });

    const ruling = ctx.pick({
      input: buildMockPolicyInput({ check: buildMockAttemptCheck(answeredAtMs) }),
      isTapped: false,
      isAnswerTapped: false,
      ruleRuling: (latestAfterMs) => {
        asked.push(latestAfterMs);

        return { kind, text: 'the rule later decides', credits: [rule] };
      },
    });

    expect({ kind: ruling.kind, asked }).toStrictEqual({ kind: expected, asked: [answeredAtMs] });
  },
);

test('it asks the rules again about an attempt that no answer let through', () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'ask-notes', ruling: 'ask' });

  const ruling = ctx.pick({
    input: buildMockPolicyInput({ check: buildMockAttemptCheck(null) }),
    isTapped: false,
    isAnswerTapped: false,
    ruleRuling: () => ({ kind: 'ask', text: 'the rule ask-notes asks', credits: [rule] }),
  });

  expect(ruling.kind).toBe('ask');
});

test('it refuses a widening of the assistant that a deny rule matches, before asking about the widening', () => {
  const ctx = setupTest();
  const deny = buildMockStoredRule({ name: 'no sharing', ruling: 'deny' }, { version: 2 });

  const input = buildMockPolicyInput({
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  expect(
    ctx.pick({
      input,
      isTapped: false,
      isAnswerTapped: false,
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

test('it refuses an attempt after an answer when any deny matches and the latest word does not win', () => {
  const ctx = setupTest();
  const asked: (number | null)[] = [];
  const deny = buildMockStoredRule({ name: 'older', ruling: 'deny' });
  const check = buildMockAttemptCheck(Date.UTC(2031, 2, 2));

  const ruling = ctx.pick(
    {
      input: buildMockPolicyInput({ check }),
      isTapped: false,
      isAnswerTapped: false,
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
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: true },
  });

  const ruling = ctx.pick(
    {
      input,
      isTapped: false,
      isAnswerTapped: false,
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
