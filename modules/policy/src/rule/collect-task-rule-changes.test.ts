import { expect, test } from 'bun:test';
import type { Rule } from '../types';
import type { TaskRuleChanges, TaskTool } from './collect-task-rule-changes';
import { collectTaskRuleChanges } from './collect-task-rule-changes';

test('it excepts the task from the delete ask rule and allows its delete tool', () => {
  const rules: Rule[] = [
    { id: 'ask-permanent-deletes', outcome: 'ask', effects: ['delete'] },
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
  ];

  const found = collectTaskRuleChanges({
    rules,
    task: 'tidy-downloads',
    tools: [
      { name: 'files.list', effects: ['read'] },
      { name: 'files.delete', effects: ['delete'] },
    ],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({
    changes: [
      {
        ruleID: 'ask-permanent-deletes',
        before: { id: 'ask-permanent-deletes', outcome: 'ask', effects: ['delete'] },
        after: {
          id: 'ask-permanent-deletes',
          outcome: 'ask',
          effects: ['delete'],
          except: [{ tasks: ['tidy-downloads'] }],
        },
      },
      {
        ruleID: null,
        before: null,
        after: {
          id: '',
          outcome: 'allow',
          contexts: ['task'],
          tasks: ['tidy-downloads'],
          tools: ['files.delete'],
          effects: ['delete'],
          destinations: ['@task'],
        },
      },
    ],
    mayStillAsk: [],
  } satisfies TaskRuleChanges);
});

test('it proposes nothing for a task whose tools an allow rule covers and no ask rule catches', () => {
  const found = collectTaskRuleChanges({
    rules: [{ id: 'allow-reads', outcome: 'allow', effects: ['read'] }],
    task: 'tidy-downloads',
    tools: [{ name: 'files.list', effects: ['read'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({ changes: [], mayStillAsk: [] });
});

test('it adds no second block to an ask rule whose block already names the task', () => {
  const found = collectTaskRuleChanges({
    rules: [
      {
        id: 'ask-permanent-deletes',
        outcome: 'ask',
        effects: ['delete'],
        except: [{ tasks: ['tidy-downloads'] }],
      },
      { id: 'allow-deletes', outcome: 'allow', effects: ['delete'] },
    ],
    task: 'tidy-downloads',
    tools: [{ name: 'files.delete', effects: ['delete'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({ changes: [], mayStillAsk: [] });
});

test.each<[string, Rule]>([
  [
    'an expiry',
    { id: 'allow-deletes', outcome: 'allow', effects: ['delete'], expires: '2027-01-01T00:00:00Z' },
  ],
  [
    'a condition',
    { id: 'allow-deletes', outcome: 'allow', effects: ['delete'], cel: 'task == "tidy-downloads"' },
  ],
  [
    'an exception',
    {
      id: 'allow-deletes',
      outcome: 'allow',
      effects: ['delete'],
      except: [{ tools: ['files.purge'] }],
    },
  ],
])('it never counts an allow rule with %s as covering a tool', (_name, allow) => {
  const found = collectTaskRuleChanges({
    rules: [allow],
    task: 'tidy-downloads',
    tools: [{ name: 'files.delete', effects: ['delete'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found.changes.map((change) => change.after.tools)).toStrictEqual([['files.delete']]);
});

test.each<[string, Rule]>([
  [
    'checks',
    {
      id: 'ask-big-deletes',
      outcome: 'ask',
      effects: ['delete'],
      checks: [{ arg: 'path', op: 'matches', value: '/home/*' }],
    },
  ],
  ['a condition', { id: 'ask-big-deletes', outcome: 'ask', effects: ['delete'], cel: 'true' }],
  ['sources', { id: 'ask-big-deletes', outcome: 'ask', effects: ['delete'], sources: ['outside'] }],
  ['a variant of the tool', { id: 'ask-big-deletes', outcome: 'ask', tools: ['files.delete/*'] }],
])('it leaves an ask rule with %s, and lists the tool it may catch', (_name, ask) => {
  const found = collectTaskRuleChanges({
    rules: [ask, { id: 'allow-deletes', outcome: 'allow', effects: ['delete'] }],
    task: 'tidy-downloads',
    tools: [{ name: 'files.delete', effects: ['delete'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({
    changes: [],
    mayStillAsk: [{ tool: 'files.delete', reason: 'ask_rule' }],
  });
});

test('it never proposes a change to a deny rule', () => {
  const found = collectTaskRuleChanges({
    rules: [
      { id: 'deny-deletes', outcome: 'deny', effects: ['delete'] },
      { id: 'allow-deletes', outcome: 'allow', effects: ['delete'] },
    ],
    task: 'tidy-downloads',
    tools: [{ name: 'files.delete', effects: ['delete'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({ changes: [], mayStillAsk: [] });
});

test('it excepts the task from an ask rule that catches skill.write, as from any ask rule', () => {
  const tools: TaskTool[] = [
    { name: 'skill.write', effects: ['write'] },
    { name: 'files.delete', effects: ['delete'] },
  ];

  const found = collectTaskRuleChanges({
    rules: [
      { id: 'ask-writes', outcome: 'ask', effects: ['write', 'delete'] },
      { id: 'allow-deletes', outcome: 'allow', effects: ['delete'] },
    ],
    task: 'tidy-downloads',
    tools,
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({
    changes: [
      {
        ruleID: 'ask-writes',
        before: { id: 'ask-writes', outcome: 'ask', effects: ['write', 'delete'] },
        after: {
          id: 'ask-writes',
          outcome: 'ask',
          effects: ['write', 'delete'],
          except: [{ tasks: ['tidy-downloads'] }],
        },
      },
      {
        ruleID: null,
        before: null,
        after: {
          id: '',
          outcome: 'allow',
          contexts: ['task'],
          tasks: ['tidy-downloads'],
          tools: ['skill.write'],
          effects: ['write'],
          destinations: ['@task'],
        },
      },
    ],
    mayStillAsk: [],
  });
});

test('it adds an allow rule for skill.write beside an allow rule with checks', () => {
  const found = collectTaskRuleChanges({
    rules: [
      {
        id: 'allow-skill-notes',
        outcome: 'allow',
        tools: ['skill.write'],
        checks: [{ arg: 'skill', op: 'eq', value: 'notes' }],
      },
    ],
    task: 'tidy-downloads',
    tools: [{ name: 'skill.write', effects: ['write'] }],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found).toStrictEqual({
    changes: [
      {
        ruleID: null,
        before: null,
        after: {
          id: '',
          outcome: 'allow',
          contexts: ['task'],
          tasks: ['tidy-downloads'],
          tools: ['skill.write'],
          effects: ['write'],
          destinations: ['@task'],
        },
      },
    ],
    mayStillAsk: [],
  });
});

test('it limits each allow rule to its own tool and effects', () => {
  const found = collectTaskRuleChanges({
    rules: [],
    task: 'tidy-downloads',
    tools: [
      { name: 'files.move', effects: ['write'] },
      { name: 'files.delete', effects: ['delete'] },
    ],
    at: Date.parse('2026-12-06T09:00:00Z'),
  });

  expect(found.changes.map((change) => change.after)).toStrictEqual([
    {
      id: '',
      outcome: 'allow',
      contexts: ['task'],
      tasks: ['tidy-downloads'],
      tools: ['files.move'],
      effects: ['write'],
      destinations: ['@task'],
    },
    {
      id: '',
      outcome: 'allow',
      contexts: ['task'],
      tasks: ['tidy-downloads'],
      tools: ['files.delete'],
      effects: ['delete'],
      destinations: ['@task'],
    },
  ]);
});
