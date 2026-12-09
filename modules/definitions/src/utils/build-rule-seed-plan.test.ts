import { expect, test } from 'bun:test';
import { buildRuleSeedPlan } from './build-rule-seed-plan';

test('it applies a definitions edit that narrows and seeds the new version', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-deny',
        rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] },
        path: 'rules/mail.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } }],
    runtime: [],
  });

  expect(plan).toStrictEqual({
    seeded: [{ hash: 'h-deny', rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] } }],
    applied: [
      {
        ruleID: 'mail',
        before: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        after: { hash: 'h-deny', rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] } },
        change: 'narrowing',
      },
    ],
    adopted: [],
    retired: [],
    overlaid: [],
    inForce: [
      {
        rule: { hash: 'h-deny', rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] } },
        changeID: null,
      },
    ],
  });
});

test('it applies a definitions edit that widens and seeds the new version', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-ask',
        rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] },
        path: 'rules/mail.yaml',
      },
    ],
    seeded: [{ hash: 'h-deny', rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] } }],
    runtime: [],
  });

  expect(plan).toStrictEqual({
    seeded: [{ hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } }],
    applied: [
      {
        ruleID: 'mail',
        before: { hash: 'h-deny', rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] } },
        after: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        change: 'widening',
      },
    ],
    adopted: [],
    retired: [],
    overlaid: [],
    inForce: [
      {
        rule: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        changeID: null,
      },
    ],
  });
});

test.each<[string, string, 'allow' | 'deny', string[]]>([
  ['an allow', 'narrowing', 'allow', []],
  ['a deny', 'widening', 'deny', []],
])('it plans the removal of %s from the definitions as a %s', (_name, change, outcome, inForce) => {
  const plan = buildRuleSeedPlan({
    definitions: [],
    seeded: [{ hash: 'h-web', rule: { id: 'web', outcome, tools: ['web.fetch'] } }],
    runtime: [],
  });

  expect({
    changes: plan.applied.map((edit) => [edit.ruleID, edit.change]),
    inForce: plan.inForce.map((entry) => entry.rule.rule.id),
  }).toStrictEqual({ changes: [['web', change]], inForce });
});

test('it keeps a runtime change in force over a definitions edit to its rule', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-deny',
        rule: { id: 'mail', outcome: 'deny', tools: ['mail.send'] },
        path: 'rules/mail.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } }],
    runtime: [
      {
        changeID: 'change-1',
        ruleID: 'mail',
        rule: { hash: 'h-allow', rule: { id: 'mail', outcome: 'allow', tools: ['mail.send'] } },
        base: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        beneath: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        changedBy: 'owner',
        reason: 'Mail to the team is fine.',
        changedAt: 1,
      },
    ],
  });

  expect({
    applied: plan.applied,
    inForce: plan.inForce.map((entry) => [entry.rule.hash, entry.changeID]),
  }).toStrictEqual({ applied: [], inForce: [['h-allow', 'change-1']] });
});

test('it adopts a runtime change once the definitions hold its version', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-allow',
        rule: { id: 'mail', outcome: 'allow', tools: ['mail.send'] },
        path: 'rules/mail.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } }],
    runtime: [
      {
        changeID: 'change-1',
        ruleID: 'mail',
        rule: { hash: 'h-allow', rule: { id: 'mail', outcome: 'allow', tools: ['mail.send'] } },
        base: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        beneath: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        changedBy: 'owner',
        reason: 'Mail to the team is fine.',
        changedAt: 1,
      },
    ],
  });

  expect({
    adopted: plan.adopted.map((change) => change.changeID),
    applied: plan.applied.map((edit) => [edit.ruleID, edit.change]),
    inForce: plan.inForce.map((entry) => [entry.rule.hash, entry.changeID]),
  }).toStrictEqual({
    adopted: ['change-1'],
    applied: [['mail', 'unchanged']],
    inForce: [['h-allow', null]],
  });
});

test("it retires a job's rule change once the repo moves its rule, and applies the repo's rule", () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-deny',
        rule: { id: 'deletes', outcome: 'deny', effects: ['delete'] },
        path: 'rules/deletes.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } }],
    runtime: [
      {
        changeID: 'change-1',
        ruleID: 'deletes',
        rule: {
          hash: 'h-excepted',
          rule: {
            id: 'deletes',
            outcome: 'ask',
            effects: ['delete'],
            except: [{ tasks: ['tidy-downloads'] }, { tasks: ['clear-trash'] }],
          },
        },
        base: { hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } },
        beneath: { hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } },
        changedBy: 'owner',
        reason: 'Approved for the task clear-trash',
        changedAt: 1,
      },
    ],
    retirable: new Set(['change-1']),
  });

  expect({
    retired: plan.retired.map((change) => change.changeID),
    overlaid: plan.overlaid,
    inForce: plan.inForce.map((entry) => [entry.rule.hash, entry.changeID]),
  }).toStrictEqual({ retired: ['change-1'], overlaid: [], inForce: [['h-deny', null]] });
});

test('it keeps an owner change in force as a conflict when the repo moves its rule', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-deny',
        rule: { id: 'deletes', outcome: 'deny', effects: ['delete'] },
        path: 'rules/deletes.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } }],
    runtime: [
      {
        changeID: 'change-1',
        ruleID: 'deletes',
        rule: { hash: 'h-allow', rule: { id: 'deletes', outcome: 'allow', effects: ['delete'] } },
        base: { hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } },
        beneath: { hash: 'h-ask', rule: { id: 'deletes', outcome: 'ask', effects: ['delete'] } },
        changedBy: 'owner',
        reason: 'Deletes are fine.',
        changedAt: 1,
      },
    ],
    retirable: new Set(['change-2']),
  });

  expect({
    retired: plan.retired,
    inForce: plan.inForce.map((entry) => [entry.rule.hash, entry.changeID]),
  }).toStrictEqual({ retired: [], inForce: [['h-allow', 'change-1']] });
});

test('it leaves out a rule that a runtime change removed', () => {
  const plan = buildRuleSeedPlan({
    definitions: [
      {
        hash: 'h-ask',
        rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] },
        path: 'rules/mail.yaml',
      },
    ],
    seeded: [{ hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } }],
    runtime: [
      {
        changeID: 'change-1',
        ruleID: 'mail',
        rule: null,
        base: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        beneath: { hash: 'h-ask', rule: { id: 'mail', outcome: 'ask', tools: ['mail.send'] } },
        changedBy: 'owner',
        reason: 'Mail no longer needs a check.',
        changedAt: 1,
      },
    ],
  });

  expect(plan.inForce).toStrictEqual([]);
});
