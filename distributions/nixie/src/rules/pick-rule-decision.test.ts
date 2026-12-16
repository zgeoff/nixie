import { expect, test } from 'bun:test';
import { buildMockRuleCall } from '../test-utils/build-mock-rule-call.ts';
import { pickRuleDecision } from './pick-rule-decision.ts';
import type { NixieRule } from './types.ts';

test('it refuses a call that a deny rule matches, past a matching ask and allow', () => {
  const rules: NixieRule[] = [
    { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
    { id: 'ask-writes', outcome: 'ask', effects: ['write'], hasCondition: false },
    {
      id: 'deny-notes',
      outcome: 'deny',
      tools: ['notebook.*'],
      hasCondition: false,
      note: 'No notes.',
    },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual({
    kind: 'deny',
    reason: 'the rule deny-notes refuses notebook.write (No notes.)',
  });
});

test('it holds a call that an ask rule matches, past a matching allow', () => {
  const rules: NixieRule[] = [
    { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
    { id: 'ask-writes', outcome: 'ask', effects: ['write'], hasCondition: false },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual({
    kind: 'hold',
    reason: 'the rule ask-writes asks before notebook.write',
  });
});

test('it allows a call that only an allow rule matches', () => {
  const rules: NixieRule[] = [
    { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual({ kind: 'allow' });
});

test('it holds a call that no rule matches', () => {
  const rules: NixieRule[] = [
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], hasCondition: false },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual({
    kind: 'hold',
    reason: 'no rule allows notebook.write',
  });
});

test('it names the matching rule with the lowest ID, whatever the order of the rules', () => {
  const rules: NixieRule[] = [
    { id: 'b-ask', outcome: 'ask', effects: ['write'], hasCondition: false },
    { id: 'a-ask', outcome: 'ask', tools: ['notebook.write'], hasCondition: false },
  ];

  expect([
    pickRuleDecision(rules, buildMockRuleCall()),
    pickRuleDecision(rules.toReversed(), buildMockRuleCall()),
  ]).toStrictEqual([
    { kind: 'hold', reason: 'the rule a-ask asks before notebook.write' },
    { kind: 'hold', reason: 'the rule a-ask asks before notebook.write' },
  ]);
});

test('it holds a call whose effects an allow rule covers only in part', () => {
  const rules: NixieRule[] = [
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], hasCondition: false },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall({ effects: ['read', 'write'] }))).toStrictEqual({
    kind: 'hold',
    reason: 'no rule allows notebook.write',
  });
});

test.each([
  ['allow', { kind: 'hold', reason: 'no rule allows notebook.write' }],
  ['ask', { kind: 'hold', reason: 'the rule cond asks before notebook.write' }],
  [
    'deny',
    {
      kind: 'hold',
      reason: "the rule cond may refuse notebook.write, and its condition can't be checked",
    },
  ],
] as const)('it reads the condition of a %s rule as one that errors', (outcome, decision) => {
  const rules: NixieRule[] = [
    { id: 'cond', outcome, tools: ['notebook.write'], hasCondition: true },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual(decision);
});

test('it lets a deny that matches win over a deny whose condition errors', () => {
  const rules: NixieRule[] = [
    { id: 'a-deny', outcome: 'deny', tools: ['notebook.write'], hasCondition: true },
    { id: 'b-deny', outcome: 'deny', tools: ['notebook.write'], hasCondition: false },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual({
    kind: 'deny',
    reason: 'the rule b-deny refuses notebook.write',
  });
});

test.each([
  ['the conversation', 'conversation', null, { kind: 'allow' }],
  [
    'a task',
    'task',
    null,
    { kind: 'hold', reason: 'the rule ask-in-tasks asks before notebook.write' },
  ],
  ['the job tidy-notes', 'task', 'tidy-notes', { kind: 'allow' }],
] as const)(
  'it decides the same call by its context when it runs in %s',
  (_title, context, task, decision) => {
    const rules: NixieRule[] = [
      { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
      {
        id: 'ask-in-tasks',
        outcome: 'ask',
        contexts: ['task'],
        except: [{ tasks: ['tidy-notes'] }],
        hasCondition: false,
      },
    ];

    expect(pickRuleDecision(rules, buildMockRuleCall({ context, task }))).toStrictEqual(decision);
  },
);

test.each([
  [
    'eq',
    { arg: 'title', op: 'eq', value: 'groceries' },
    { kind: 'deny', reason: 'the rule deny-title refuses notebook.write' },
  ],
  [
    'in',
    { arg: 'title', op: 'in', value: ['chores', 'groceries'] },
    { kind: 'deny', reason: 'the rule deny-title refuses notebook.write' },
  ],
  [
    'matches',
    { arg: 'title', op: 'matches', value: 'gro*' },
    { kind: 'deny', reason: 'the rule deny-title refuses notebook.write' },
  ],
  ['a missing argument', { arg: 'folder.name', op: 'eq', value: 'x' }, { kind: 'allow' }],
  ['a value that differs', { arg: 'title', op: 'eq', value: 'chores' }, { kind: 'allow' }],
] as const)('it checks an argument with %s', (_title, check, decision) => {
  const rules: NixieRule[] = [
    { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
    {
      id: 'deny-title',
      outcome: 'deny',
      tools: ['notebook.write'],
      checks: [check],
      hasCondition: false,
    },
  ];

  expect(pickRuleDecision(rules, buildMockRuleCall())).toStrictEqual(decision);
});

test('it lets an allow rule with a list argument check allow only when every value passes', () => {
  const rules: NixieRule[] = [
    {
      id: 'allow-tags',
      outcome: 'allow',
      checks: [{ arg: 'tags', op: 'in', value: ['home', 'garden'] }],
      hasCondition: false,
    },
  ];

  expect([
    pickRuleDecision(rules, buildMockRuleCall({ input: { tags: ['home', 'garden'] } })),
    pickRuleDecision(rules, buildMockRuleCall({ input: { tags: ['home', 'work'] } })),
  ]).toStrictEqual([{ kind: 'allow' }, { kind: 'hold', reason: 'no rule allows notebook.write' }]);
});

test('it stops matching an expired rule', () => {
  const rules: NixieRule[] = [
    { id: 'allow-trip', outcome: 'allow', expiresAtMs: Date.UTC(2031, 2, 4), hasCondition: false },
  ];

  const before = buildMockRuleCall({ nowMs: Date.UTC(2031, 2, 3) });
  const at = buildMockRuleCall({ nowMs: Date.UTC(2031, 2, 4) });

  expect([pickRuleDecision(rules, before), pickRuleDecision(rules, at)]).toStrictEqual([
    { kind: 'allow' },
    { kind: 'hold', reason: 'no rule allows notebook.write' },
  ]);
});

test.each([
  [
    'an allow rule with destinations covers it',
    { id: 'allow-sends', outcome: 'allow', destinations: ['@known'], hasCondition: false },
    { kind: 'allow' },
  ],
  [
    "v1's place-read rule does not cover it",
    { id: 'place-read', outcome: 'allow', destinations: ['@known'], hasCondition: false },
    { kind: 'hold', reason: 'no rule allows notebook.write' },
  ],
  [
    'an ask rule with destinations does not catch it',
    { id: 'ask-sends', outcome: 'ask', destinations: ['*'], hasCondition: false },
    { kind: 'hold', reason: 'no rule allows notebook.write' },
  ],
  [
    'a rule on vault groups does not match it',
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['household'], hasCondition: false },
    { kind: 'hold', reason: 'no rule allows notebook.write' },
  ],
] as const)(
  'it reads a call that names no destination or vault entry so that %s',
  (_title, rule, decision) => {
    expect(pickRuleDecision([rule], buildMockRuleCall())).toStrictEqual(decision);
  },
);

test('it skips an ask rule for a call one of its except blocks covers whole', () => {
  const rules: NixieRule[] = [
    { id: 'allow-writes', outcome: 'allow', effects: ['write', 'delete'], hasCondition: false },
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tools: ['notebook.forget'] }],
      hasCondition: false,
    },
  ];

  expect([
    pickRuleDecision(
      rules,
      buildMockRuleCall({ operation: 'notebook.forget', effects: ['delete'] }),
    ),
    pickRuleDecision(
      rules,
      buildMockRuleCall({ operation: 'reminders.forget', effects: ['delete'] }),
    ),
  ]).toStrictEqual([
    { kind: 'allow' },
    { kind: 'hold', reason: 'the rule ask-deletes asks before reminders.forget' },
  ]);
});
