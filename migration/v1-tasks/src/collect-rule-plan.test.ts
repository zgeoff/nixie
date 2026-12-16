import { expect, test } from 'bun:test';
import { collectRulePlan } from './collect-rule-plan';
import { buildMockRuleNames } from './test-utils/build-mock-rule-names';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source';

test("it carries a job's approved clock rule on the job's v2 ID, and leaves out the task tools a v2 task can't call or would widen", () => {
  const source = buildMockV1RuleSource(
    ['task.list', 'task.message', 'task.report', 'time.now'].map((tool, index) => ({
      id: `task-rule${String(index)}`,
      outcome: 'allow',
      tools: [tool],
      contexts: ['task'],
      tasks: ['weekly-seed-check'],
      destinations: ['@task'],
    })),
  );

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ),
  ).toStrictEqual({
    carried: [
      {
        id: 'task-rule3',
        body: {
          outcome: 'allow',
          tools: ['time.now'],
          contexts: ['task'],
          tasks: ['6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6'],
          destinations: ['@task'],
        },
        notes: [
          'approved by the owner in v1 on 2026-12-01, in the change change-task-rule3: Approved for the task weekly-seed-check',
          "tasks names the job imported from v1's task weekly-seed-check",
        ],
        attention: [
          "v2 doesn't check destinations, so this rule allows its calls whatever they name",
        ],
      },
    ],
    leftOut: [
      { id: 'task-rule0', reason: 'task.list: a v2 task never calls tasks.list' },
      {
        id: 'task-rule1',
        reason:
          "task.message: a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks",
      },
      {
        id: 'task-rule2',
        reason: "task.report: a task's final answer is its report, so remove the name",
      },
    ],
    refusals: [],
    excluded: [
      { table: 'rules', rows: 1, reason: 'an in-force rule the candidate rules file carries' },
      {
        table: 'rules',
        rows: 3,
        reason: 'an in-force rule the candidate leaves out, for the reason the outcome gives',
      },
      {
        table: 'runtime_rules',
        rows: 4,
        reason:
          "a rule change; its records stay in imported history, and the candidate names each carried rule's change",
      },
      {
        table: 'rule_versions',
        rows: 4,
        reason: 'a rule version; the candidate carries each version in force',
      },
    ],
  });
});

test("it keeps an ask rule on a job's task messages as a hold on tasks.send", () => {
  const source = buildMockV1RuleSource([
    { id: 'ask-messages', outcome: 'ask', tools: ['task.message'], contexts: ['task'] },
  ]);

  expect(collectRulePlan(source, new Map(), buildMockRuleNames()).carried).toStrictEqual([
    expect.objectContaining({
      id: 'ask-messages',
      body: { outcome: 'ask', tools: ['tasks.send'], contexts: ['task'] },
    }),
  ]);
});

test('it leaves out a deny rule for a v1 task no job was imported from, since it matches no v2 call', () => {
  const source = buildMockV1RuleSource([
    { id: 'deny-old', outcome: 'deny', tools: ['time.now'], tasks: ['retired-digest'] },
  ]);

  expect(collectRulePlan(source, new Map(), buildMockRuleNames())).toMatchObject({
    carried: [],
    leftOut: [
      { id: 'deny-old', reason: 'retired-digest: no v2 job was imported from this v1 task' },
    ],
    refusals: [],
  });
});

test("it carries a job's exception to an ask rule on the job's v2 ID, and drops an exception for a job that wasn't imported", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'ask-reminders',
      outcome: 'ask',
      tools: ['reminder.set'],
      except: [{ tasks: ['weekly-seed-check'] }, { tasks: ['retired-digest'] }],
    },
  ]);

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ).carried,
  ).toStrictEqual([
    {
      id: 'ask-reminders',
      body: {
        outcome: 'ask',
        tools: ['reminders.set'],
        except: [{ tasks: ['6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6'] }],
      },
      notes: [
        'approved by the owner in v1 on 2026-12-01, in the change change-ask-reminders: Approved for the task weekly-seed-check',
        "tasks names the job imported from v1's task weekly-seed-check",
      ],
      attention: [
        'the except block 2 is left out, so the rule also holds those calls: retired-digest: no v2 job was imported from this v1 task',
      ],
    },
  ]);
});

test("it carries a rule from v1's definitions folder, naming its file", () => {
  const source = buildMockV1RuleSource([], {
    rules: [{ rule_id: 'clock', rule_hash: 'hash-clock', origin: 'definitions' }],
    versions: [
      { rule_hash: 'hash-clock', rule: '{"id":"clock","outcome":"allow","tools":["time.now"]}' },
    ],
    folderRules: [{ rule_id: 'clock', path: 'rules/everyday.yaml' }],
  });

  expect(collectRulePlan(source, new Map(), buildMockRuleNames()).carried).toStrictEqual([
    {
      id: 'clock',
      body: { outcome: 'allow', tools: ['time.now'] },
      notes: ["from v1's definitions folder, in rules/everyday.yaml"],
      attention: [],
    },
  ]);
});

test('it carries no removed rule, and accounts for it as history', () => {
  const source = buildMockV1RuleSource([], {
    rules: [{ rule_id: 'gone', rule_hash: null, origin: 'nixie' }],
  });

  expect(collectRulePlan(source, new Map(), buildMockRuleNames())).toStrictEqual({
    carried: [],
    leftOut: [],
    refusals: [],
    excluded: [
      { table: 'rules', rows: 1, reason: 'a removed rule; its records stay in imported history' },
    ],
  });
});

test.each([
  [
    'rule-authority-unknown',
    'an allow rule nixie put in force',
    buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }], {
      changes: [
        {
          change_id: 'change-clock',
          rule_id: 'clock',
          rule_hash: 'hash-clock',
          state: 'in_force',
          changed_by: 'nixie',
          reason: 'Narrowed',
          changed_at: Date.UTC(2026, 11, 1),
        },
      ],
    }),
  ],
  [
    'rule-change-missing',
    'a runtime rule with no change in force',
    buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }], {
      changes: [],
    }),
  ],
  [
    'rule-unreadable',
    'a rule whose text is missing',
    buildMockV1RuleSource([{ id: 'clock', outcome: 'allow', tools: ['time.now'] }], {
      versions: [],
    }),
  ],
])('it refuses with %s for %s', (code, _case, source) => {
  expect(collectRulePlan(source, new Map(), buildMockRuleNames())).toMatchObject({
    carried: [],
    leftOut: [],
    refusals: [{ code }],
  });
});

test("it keeps a job's grant of every tool from a task's tasks.send, which can also reach the main thread", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'job-all',
      outcome: 'allow',
      tools: ['*'],
      contexts: ['task'],
      tasks: ['weekly-seed-check'],
    },
  ]);

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ).carried,
  ).toStrictEqual([
    {
      id: 'job-all',
      body: {
        outcome: 'allow',
        tools: ['*'],
        contexts: ['task'],
        tasks: ['6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6'],
        except: [{ tools: ['tasks.send'], contexts: ['task'] }],
      },
      notes: [
        'approved by the owner in v1 on 2026-12-01, in the change change-job-all: Approved for the task weekly-seed-check',
        "tasks names the job imported from v1's task weekly-seed-check",
      ],
      attention: [
        "this rule doesn't allow a task's tasks.send, which v1 had no tool for and which can also reach the main thread; v1's task.message reached only tasks",
      ],
    },
  ]);
});

test("it keeps a grant of task.message from the conversation and tasks as the conversation's tasks.message, and says the task's part is left out", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'allow-messages',
      outcome: 'allow',
      tools: ['task.message'],
      contexts: ['conversation', 'task'],
    },
  ]);

  expect(collectRulePlan(source, new Map(), buildMockRuleNames()).carried).toStrictEqual([
    {
      id: 'allow-messages',
      body: { outcome: 'allow', tools: ['tasks.message'], contexts: ['conversation', 'task'] },
      notes: [
        'approved by the owner in v1 on 2026-12-01, in the change change-allow-messages: Approved for the task weekly-seed-check',
      ],
      attention: [
        "left out task.message: its use from a task: a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks",
      ],
    },
  ]);
});

test('it keeps a hold on task.message from the conversation and tasks as a hold on tasks.message and tasks.send', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'ask-messages',
      outcome: 'ask',
      tools: ['task.message'],
      contexts: ['conversation', 'task'],
    },
  ]);

  expect(collectRulePlan(source, new Map(), buildMockRuleNames()).carried).toStrictEqual([
    expect.objectContaining({
      body: {
        outcome: 'ask',
        tools: ['tasks.message', 'tasks.send'],
        contexts: ['conversation', 'task'],
      },
    }),
  ]);
});

test('it reads a grant that names a job and no contexts as a task-only grant, so task.message is left out', () => {
  const source = buildMockV1RuleSource([
    { id: 'job-messages', outcome: 'allow', tools: ['task.message'], tasks: ['weekly-seed-check'] },
  ]);

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ).leftOut,
  ).toStrictEqual([
    {
      id: 'job-messages',
      reason:
        "task.message: a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks",
    },
  ]);
});

test("it drops a job's exception to an ask rule on every tool, so the rule still holds the job's tasks.send", () => {
  const source = buildMockV1RuleSource([
    { id: 'ask-all', outcome: 'ask', tools: ['*'], except: [{ tasks: ['weekly-seed-check'] }] },
  ]);

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ).carried,
  ).toStrictEqual([
    {
      id: 'ask-all',
      body: { outcome: 'ask', tools: ['*'] },
      notes: [
        'approved by the owner in v1 on 2026-12-01, in the change change-ask-all: Approved for the task weekly-seed-check',
      ],
      attention: [
        "the except block 1 is left out, so the rule also holds those calls: it would let a job's tasks.send skip this rule, and tasks.send can also reach the main thread",
      ],
    },
  ]);
});

test("it leaves out a grant that names v2's tasks.send for a job, since v1 had no such tool", () => {
  const source = buildMockV1RuleSource([
    { id: 'job-send', outcome: 'allow', tools: ['tasks.send'], tasks: ['weekly-seed-check'] },
  ]);

  expect(
    collectRulePlan(
      source,
      new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
      buildMockRuleNames(),
    ).leftOut,
  ).toStrictEqual([
    {
      id: 'job-send',
      reason:
        "tasks.send: a v2 task messages with tasks.send, which can also reach the main thread, and a rule can't keep it to tasks",
    },
  ]);
});
