import { expect, test } from 'bun:test';
import { formatRuleName } from './format-rule-name.ts';

test.each([
  ['the name of the task', 'the task “Seeds”', 'tools of the task “Seeds” at its sites'],
  ['the ID when no name was found', 'tasks.task task-1', 'tools of the task task-1 at its sites'],
])('it shows %s in the name that nixie gave the rule', (_name, name, shown) => {
  const subjects = [{ subject: { type: 'tasks.task', id: 'task-1' }, name }];

  expect(formatRuleName('tools of the task task-1 at its sites', subjects)).toBe(shown);
});

test('it keeps a name of yours', () => {
  const subjects = [{ subject: { type: 'tasks.task', id: 'task-1' }, name: 'the task “Seeds”' }];

  expect(formatRuleName('seed orders', subjects)).toBe('seed orders');
});
