import { expect, test } from 'bun:test';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import type { RuleBody, RuleCheck, RuledAction, RulingKind, StoredRule } from '../types.ts';
import { pickRuling } from './pick-ruling.ts';

function setupTest() {
  return {
    pick: (rules: readonly StoredRule[], action: RuledAction, ceilingID: string | null = null) =>
      pickRuling(rules, action, () => ({ condition: toConditionInput(action) }), ceilingID),
  };
}

test('it refuses an action that a deny rule matches, past a matching ask and allow', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const ask = buildMockStoredRule({
    name: 'ask-writes',
    ruling: 'ask',
    impact: { changesData: true },
  });

  const deny = buildMockStoredRule({
    name: 'deny-notes',
    ruling: 'deny',
    effects: ['notebook.*'],
    note: 'No notes.',
  });

  expect(ctx.pick([allow, ask, deny], buildMockRuledAction())).toStrictEqual({
    kind: 'deny',
    text: 'the rule deny-notes refuses notebook.write (No notes.)',
    credits: [deny],
    deniedBy: [{ rule: 'deny-notes', note: 'No notes.' }],
  });
});

test('it asks about an action that an ask rule matches, past a matching allow', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const ask = buildMockStoredRule({
    name: 'ask-writes',
    ruling: 'ask',
    impact: { changesData: true },
  });

  expect(ctx.pick([allow, ask], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: 'the rule ask-writes asks before notebook.write',
    credits: [ask],
    held: { by: 'ask-rule', rule: 'ask-writes' },
  });
});

test('it allows an action that only an allow rule matches, crediting the rule and its version', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule(
    { name: 'allow-notes', ruling: 'allow', effects: ['notebook.write'] },
    { version: 3 },
  );

  expect(ctx.pick([allow], buildMockRuledAction())).toStrictEqual({
    kind: 'allow',
    text: 'the rule allow-notes allows notebook.write',
    credits: [allow],
  });
});

test('it asks about an action that no rule matches', () => {
  const ctx = setupTest();

  const reads = buildMockStoredRule({
    name: 'allow-reads',
    ruling: 'allow',
    effects: ['notebook.read'],
  });

  expect(ctx.pick([reads], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test('it credits every matching rule of the deciding kind, whatever the order of the rules', () => {
  const ctx = setupTest();
  const first = buildMockStoredRule({ name: 'a-ask', ruling: 'ask', effects: ['notebook.write'] });

  const second = buildMockStoredRule({
    name: 'b-ask',
    ruling: 'ask',
    impact: { changesData: true },
  });

  const expected = {
    kind: 'ask' as const,
    text: 'the rule a-ask asks before notebook.write; the rule b-ask asks before notebook.write',
    credits: [first, second],
    held: { by: 'ask-rule' as const, rule: 'a-ask' },
  };

  expect([
    ctx.pick([second, first], buildMockRuledAction()),
    ctx.pick([first, second], buildMockRuledAction()),
  ]).toStrictEqual([expected, expected]);
});

test('it asks about an action whose effects an allow rule covers only in part', () => {
  const ctx = setupTest();

  const reads = buildMockStoredRule({
    name: 'allow-reads',
    ruling: 'allow',
    effects: ['notebook.read'],
  });

  const action = buildMockRuledAction({ effects: ['notebook.read', 'notebook.write'] });

  expect(ctx.pick([reads], action)).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test.each([
  [
    'allow',
    {
      kind: 'ask',
      text: 'no rule allows notebook.write',
      credits: [],
      held: { by: 'no-rule' },
      conditionErrors: [{ rule: 'cond', ruling: 'allow', code: 'no_such_key', missing: 'missing' }],
    },
  ],
  [
    'ask',
    {
      kind: 'ask',
      text: "the rule cond may decide notebook.write, and can't be checked (a note)",
      credits: ['cond'],
      held: { by: 'condition-error', rule: 'cond' },
      conditionErrors: [{ rule: 'cond', ruling: 'ask', code: 'no_such_key', missing: 'missing' }],
    },
  ],
  [
    'deny',
    {
      kind: 'ask',
      text: "the rule cond may decide notebook.write, and can't be checked (a note)",
      credits: ['cond'],
      held: { by: 'condition-error', rule: 'cond' },
      conditionErrors: [{ rule: 'cond', ruling: 'deny', code: 'no_such_key', missing: 'missing' }],
    },
  ],
] as const)('it reads a condition that errors on a %s rule', (ruling, expected) => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'cond',
    ruling,
    effects: ['notebook.write'],
    condition: 'args.missing == 1',
    note: 'a note',
  });

  const picked = ctx.pick([rule], buildMockRuledAction());
  const credits: readonly unknown[] = picked.credits.map((credit) => credit.body?.name);

  expect({ ...picked, credits }).toStrictEqual(expected);
});

test('it lets a deny that matches win over a deny whose condition errors', () => {
  const ctx = setupTest();

  const errored = buildMockStoredRule({
    name: 'a-deny',
    ruling: 'deny',
    effects: ['notebook.write'],
    condition: 'args.missing == 1',
    note: 'a note',
  });

  const deny = buildMockStoredRule({ name: 'b-deny', ruling: 'deny', effects: ['notebook.write'] });

  expect(ctx.pick([errored, deny], buildMockRuledAction())).toStrictEqual({
    kind: 'deny',
    text: 'the rule b-deny refuses notebook.write',
    credits: [deny],
    deniedBy: [{ rule: 'b-deny' }],
    conditionErrors: [{ rule: 'a-deny', ruling: 'deny', code: 'no_such_key', missing: 'missing' }],
  });
});

test('it reports the failed condition of an allow rule with the argument the call lacked, and credits no rule', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'allow-spring-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    condition: "args.season == 'spring'",
    note: 'Only spring notes.',
  });

  expect(ctx.pick([rule], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
    conditionErrors: [
      { rule: 'allow-spring-notes', ruling: 'allow', code: 'no_such_key', missing: 'season' },
    ],
  });
});

test.each([
  ['an argument it marks as content', "args.title == 'groceries'", new Set(['title'])],
  ['an argument while it marks no content', "args.title == 'groceries'", 'all'],
  [
    'an argument, when a key inside another is missing',
    "args.plot.title == 'beans'",
    new Set(['body']),
  ],
] as const)(
  'it names no missing argument when the call sent %s',
  (_title, condition, contentArgs) => {
    const ctx = setupTest();

    const rule = buildMockStoredRule({
      name: 'allow-groceries',
      ruling: 'allow',
      condition,
      note: 'Only groceries.',
    });

    const action = buildMockRuledAction({
      input: { title: 'groceries', plot: { row: 2 } },
      contentArgs,
    });

    expect(ctx.pick([rule], action).conditionErrors).toStrictEqual([
      { rule: 'allow-groceries', ruling: 'allow', code: 'no_such_key' },
    ]);
  },
);

test('it reports no failed condition for a rule whose fixed fields match another action', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'allow-spring-tags',
    ruling: 'allow',
    effects: ['notebook.tag'],
    condition: "args.season == 'spring'",
    note: 'Only spring tags.',
  });

  expect(ctx.pick([rule], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test.each([
  ['the conversation', [{ type: 'agent.thread', id: 'main' }]],
  [
    'the job tidy-notes',
    [
      { type: 'tasks.run', id: 'r2' },
      { type: 'tasks.task', id: 'tidy-notes' },
    ],
  ],
] as const)(
  'it allows an action in %s, which no ask rule for its cause covers',
  (_title, cause) => {
    const ctx = setupTest();

    const allow = buildMockStoredRule({
      name: 'allow-notes',
      ruling: 'allow',
      effects: ['notebook.write'],
    });

    const askInRuns = buildMockStoredRule({
      name: 'ask-in-runs',
      ruling: 'ask',
      cause: ['tasks.run'],
      except: [{ cause: ['tasks.run'], subjects: [{ type: 'tasks.task', id: 'tidy-notes' }] }],
    });

    expect(ctx.pick([allow, askInRuns], buildMockRuledAction({ cause }))).toStrictEqual({
      kind: 'allow',
      text: 'the rule allow-notes allows notebook.write',
      credits: [allow],
    });
  },
);

test.each([
  [
    'a task',
    [
      { type: 'tasks.task', id: 't1' },
      { type: 'tasks.run', id: 'r1' },
    ],
  ],
  [
    'another job with the same operations',
    [
      { type: 'tasks.run', id: 'r3' },
      { type: 'tasks.task', id: 'sort-mail' },
    ],
  ],
] as const)('it asks about the same action in %s, by its cause', (_title, cause) => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const askInRuns = buildMockStoredRule({
    name: 'ask-in-runs',
    ruling: 'ask',
    cause: ['tasks.run'],
    except: [{ cause: ['tasks.run'], subjects: [{ type: 'tasks.task', id: 'tidy-notes' }] }],
  });

  expect(ctx.pick([allow, askInRuns], buildMockRuledAction({ cause }))).toStrictEqual({
    kind: 'ask',
    text: 'the rule ask-in-runs asks before notebook.write',
    credits: [askInRuns],
    held: { by: 'ask-rule', rule: 'ask-in-runs' },
  });
});

test.each<[string, RuleCheck]>([
  ['eq', { arg: 'title', op: 'eq', value: 'groceries' }],
  ['in', { arg: 'title', op: 'in', value: ['chores', 'groceries'] }],
  ['matches', { arg: 'title', op: 'matches', value: 'gro*' }],
  ['lt', { arg: 'count', op: 'lt', value: 10 }],
  ['gt', { arg: 'count', op: 'gt', value: 2 }],
])('it refuses an action whose argument passes the %s check of a deny rule', (_title, check) => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const deny = buildMockStoredRule({
    name: 'deny-title',
    ruling: 'deny',
    effects: ['notebook.write'],
    checks: [check],
  });

  const action = buildMockRuledAction({ input: { title: 'groceries', count: 5 } });

  expect(ctx.pick([allow, deny], action)).toStrictEqual({
    kind: 'deny',
    text: 'the rule deny-title refuses notebook.write',
    credits: [deny],
    deniedBy: [{ rule: 'deny-title' }],
  });
});

test.each<[string, RuleCheck]>([
  ['gt on a value that is not more', { arg: 'count', op: 'gt', value: 5 }],
  ['a missing argument', { arg: 'folder.name', op: 'eq', value: 'x' }],
  ['a value that differs', { arg: 'title', op: 'eq', value: 'chores' }],
])('it passes over a deny rule whose check fails on %s', (_title, check) => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const deny = buildMockStoredRule({
    name: 'deny-title',
    ruling: 'deny',
    effects: ['notebook.write'],
    checks: [check],
  });

  const action = buildMockRuledAction({ input: { title: 'groceries', count: 5 } });

  expect(ctx.pick([allow, deny], action)).toStrictEqual({
    kind: 'allow',
    text: 'the rule allow-notes allows notebook.write',
    credits: [allow],
  });
});

test('it lets an allow rule with a list argument check allow only when every value passes', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-tags',
    ruling: 'allow',
    checks: [{ arg: 'tags', op: 'in', value: ['home', 'garden'] }],
  });

  expect([
    ctx.pick([allow], buildMockRuledAction({ input: { tags: ['home', 'garden'] } })).kind,
    ctx.pick([allow], buildMockRuledAction({ input: { tags: ['home', 'work'] } })).kind,
  ]).toStrictEqual(['allow', 'ask']);
});

test('it stops matching an expired rule', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-trip',
    ruling: 'allow',
    expiresAtMs: Date.UTC(2031, 2, 4),
  });

  const before = buildMockRuledAction({ atMs: Date.UTC(2031, 2, 3) });
  const at = buildMockRuledAction({ atMs: Date.UTC(2031, 2, 4) });

  expect([ctx.pick([allow], before).kind, ctx.pick([allow], at).kind]).toStrictEqual([
    'allow',
    'ask',
  ]);
});

interface PlacesRow {
  readonly ruling: RulingKind;
  readonly listed: NonNullable<NonNullable<RuleBody['impact']>['destinations']>;
  readonly places: RuledAction['impact']['destinations'];
  readonly kind: RulingKind;
  readonly credited: number;
}

test.each<[string, PlacesRow]>([
  [
    'an allow rule with places does not cover an action that reaches none',
    {
      ruling: 'allow',
      listed: [{ kind: 'email' }],
      places: [],
      kind: 'ask',
      credited: 0,
    },
  ],
  [
    'an ask rule with places does not catch an action that reaches none',
    {
      ruling: 'ask',
      listed: [{ kind: 'email' }],
      places: [],
      kind: 'ask',
      credited: 0,
    },
  ],
  [
    'an allow rule for no places covers an action that reaches none',
    {
      ruling: 'allow',
      listed: 'none',
      places: [],
      kind: 'allow',
      credited: 1,
    },
  ],
  [
    'an allow rule for no places does not cover an action that reaches one',
    {
      ruling: 'allow',
      listed: 'none',
      places: [{ kind: 'email', id: 'sam@school.example' }],
      kind: 'ask',
      credited: 0,
    },
  ],
  [
    'an allow rule covers an action whose every place it lists',
    {
      ruling: 'allow',
      listed: [{ kind: 'email', in: ['*@school.example'] }],
      places: [{ kind: 'email', id: 'sam@school.example' }],
      kind: 'allow',
      credited: 1,
    },
  ],
  [
    'an allow rule does not cover an action with one place it lacks',
    {
      ruling: 'allow',
      listed: [{ kind: 'email', in: ['*@school.example'] }],
      places: [
        { kind: 'email', id: 'sam@school.example' },
        { kind: 'email', id: 'kim@elsewhere.example' },
      ],
      kind: 'ask',
      credited: 0,
    },
  ],
  [
    'an ask rule catches an action with one place it lists',
    {
      ruling: 'ask',
      listed: [{ kind: 'email', in: ['*@elsewhere.example'] }],
      places: [
        { kind: 'email', id: 'sam@school.example' },
        { kind: 'email', id: 'kim@elsewhere.example' },
      ],
      kind: 'ask',
      credited: 1,
    },
  ],
])('it reads places so that %s', (_title, row) => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'places',
    ruling: row.ruling,
    impact: { destinations: row.listed },
  });

  const action = buildMockRuledAction({
    impact: {
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: row.places,
      contacts: [],
    },
  });

  const ruled = ctx.pick([rule], action);

  expect({ kind: ruled.kind, credited: ruled.credits.length }).toStrictEqual({
    kind: row.kind,
    credited: row.credited,
  });
});

test('it skips an ask rule for an action one of its except blocks covers whole', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-forgets',
    ruling: 'allow',
    effects: ['notebook.forget', 'reminders.forget'],
  });

  const ask = buildMockStoredRule({
    name: 'ask-forgets',
    ruling: 'ask',
    effects: ['*.forget'],
    except: [{ effects: ['notebook.forget'] }],
  });

  expect([
    ctx.pick(
      [allow, ask],
      buildMockRuledAction({ operation: 'notebook.forget', effects: ['notebook.forget'] }),
    ).kind,
    ctx.pick(
      [allow, ask],
      buildMockRuledAction({ operation: 'reminders.forget', effects: ['reminders.forget'] }),
    ).kind,
  ]).toStrictEqual(['allow', 'ask']);
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it rules an action the same with or without a %s rule that names only an absent effect',
  (ruling) => {
    const ctx = setupTest();

    const allow = buildMockStoredRule({
      name: 'allow-notes',
      ruling: 'allow',
      effects: ['notebook.write'],
    });

    const gone = buildMockStoredRule({ name: 'gone', ruling, effects: ['wallet.purchase'] });

    expect([
      ctx.pick([allow, gone], buildMockRuledAction()),
      ctx.pick([gone], buildMockRuledAction()),
    ]).toStrictEqual([
      { kind: 'allow', text: 'the rule allow-notes allows notebook.write', credits: [allow] },
      { kind: 'ask', text: 'no rule allows notebook.write', credits: [], held: { by: 'no-rule' } },
    ]);
  },
);

test.each([
  [
    'deny',
    {
      kind: 'deny',
      text: 'the rule mixed refuses notebook.write',
      deniedBy: [{ rule: 'mixed' }],
    },
  ],
  [
    'ask',
    {
      kind: 'ask',
      text: 'the rule mixed asks before notebook.write',
      held: { by: 'ask-rule', rule: 'mixed' },
    },
  ],
  ['allow', { kind: 'allow', text: 'the rule mixed allows notebook.write' }],
] as const)(
  'it applies a %s rule to the present effect it names beside an absent one',
  (ruling, expected) => {
    const ctx = setupTest();

    const mixed = buildMockStoredRule({
      name: 'mixed',
      ruling,
      effects: ['wallet.purchase', 'notebook.write'],
    });

    expect(ctx.pick([mixed], buildMockRuledAction())).toStrictEqual({
      ...expected,
      credits: [mixed],
    });
  },
);

test('it keeps an ask rule in force when its block names only an absent effect', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'ask-notes',
    ruling: 'ask',
    effects: ['notebook.write'],
    except: [{ effects: ['wallet.purchase'] }],
  });

  expect([
    ctx.pick([rule], buildMockRuledAction()),
    ctx.pick(
      [rule],
      buildMockRuledAction({ operation: 'reminders.set', effects: ['reminders.set'] }),
    ),
  ]).toStrictEqual([
    {
      kind: 'ask',
      text: 'the rule ask-notes asks before notebook.write',
      credits: [rule],
      held: { by: 'ask-rule', rule: 'ask-notes' },
    },
    { kind: 'ask', text: 'no rule allows reminders.set', credits: [], held: { by: 'no-rule' } },
  ]);
});

test('it spares an action from a deny when a block names its present effect beside an absent one', () => {
  const ctx = setupTest();

  const deny = buildMockStoredRule({
    name: 'no-changes',
    ruling: 'deny',
    impact: { changesData: true },
    except: [{ effects: ['wallet.purchase', 'notebook.write'] }],
  });

  expect(ctx.pick([deny], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test('it asks about every action while a rule cannot be read', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
  });

  const damaged = {
    ...buildMockStoredRule({ name: 'damaged', ruling: 'allow' }),
    body: null,
    shortID: 'u9',
  };

  expect(ctx.pick([allow, damaged], buildMockRuledAction())).toStrictEqual({
    kind: 'ask',
    text: "the rule u9 can't be read, so it may decide notebook.write",
    credits: [damaged],
  });
});

test('it allows an action with an unknown price under an allow rule that names no price', () => {
  const ctx = setupTest();
  const allow = buildMockStoredRule({ name: 'any payment', ruling: 'allow' });

  const action = buildMockRuledAction({
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
      price: null,
    },
  });

  expect(ctx.pick([allow], action)).toStrictEqual({
    kind: 'allow',
    text: 'the rule any payment allows notebook.write',
    credits: [allow],
  });
});

test('it asks about an action with an unknown price when the only allow rule names a price', () => {
  const ctx = setupTest();

  const allow = buildMockStoredRule({
    name: 'small payments',
    ruling: 'allow',
    impact: { price: { atMost: 5 } },
  });

  const action = buildMockRuledAction({
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
      price: null,
    },
  });

  expect(ctx.pick([allow], action)).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test('it refuses an action with an unknown price that a deny rule on every action matches', () => {
  const ctx = setupTest();
  const deny = buildMockStoredRule({ name: 'no-payments', ruling: 'deny' });

  const action = buildMockRuledAction({
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
      price: null,
    },
  });

  expect(ctx.pick([deny], action)).toStrictEqual({
    kind: 'deny',
    text: 'the rule no-payments refuses notebook.write',
    credits: [deny],
    deniedBy: [{ rule: 'no-payments' }],
  });
});

test('it gives an action nothing from an allow rule of the ceiling', () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'theirs', ruling: 'allow', actors: ['elder'] });
  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'ask',
    text: 'no rule allows notebook.write',
    credits: [],
    held: { by: 'no-rule' },
  });
});

test("it binds an action to the ceiling's ask rule", () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'theirs', ruling: 'ask', actors: ['elder'] });
  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'ask',
    text: 'the rule theirs asks before notebook.write',
    credits: [rule],
    held: { by: 'ask-rule', rule: 'theirs' },
  });
});

test("it binds an action to the ceiling's deny rule", () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'theirs', ruling: 'deny', actors: ['elder'] });
  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'deny',
    text: 'the rule theirs refuses notebook.write',
    credits: [rule],
    deniedBy: [{ rule: 'theirs' }],
  });
});

test('it credits a rule once when it binds both the actor and the ceiling', () => {
  const ctx = setupTest();
  const rule = buildMockStoredRule({ name: 'everyone', ruling: 'deny' });
  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'deny',
    text: 'the rule everyone refuses notebook.write',
    credits: [rule],
    deniedBy: [{ rule: 'everyone' }],
  });
});

test('it binds a condition that names the ceiling to the actor under it', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'elder-only',
    ruling: 'deny',
    condition: 'actor == "elder"',
    note: 'Not for the elder.',
  });

  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'deny',
    text: 'the rule elder-only refuses notebook.write (Not for the elder.)',
    credits: [rule],
    deniedBy: [{ rule: 'elder-only', note: 'Not for the elder.' }],
  });
});

test('it keeps an ask from a ceiling rule whose condition fails', () => {
  const ctx = setupTest();

  const rule = buildMockStoredRule({
    name: 'unchecked',
    ruling: 'deny',
    actors: ['elder'],
    condition: 'args.missing == "x"',
    note: 'Only for x.',
  });

  const ruled = ctx.pick([rule], buildMockRuledAction({ actorID: 'newcomer' }), 'elder');

  expect(ruled).toStrictEqual({
    kind: 'ask',
    text: "the rule unchecked may decide notebook.write, and can't be checked (Only for x.)",
    credits: [rule],
    held: { by: 'condition-error', rule: 'unchecked' },
    conditionErrors: [
      { rule: 'unchecked', ruling: 'deny', code: 'no_such_key', missing: 'missing' },
    ],
  });
});
