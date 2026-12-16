import { expect, test } from 'bun:test';
import { buildMockRuleCall } from './build-mock-rule-call.ts';

test('it builds a conversation call that writes a note, with the fields the test replaces', () => {
  expect(buildMockRuleCall({ context: 'task', task: 'tidy-notes' })).toStrictEqual({
    operation: 'notebook.write',
    effects: ['write'],
    context: 'task',
    task: 'tidy-notes',
    input: { title: 'groceries', body: 'eggs' },
    nowMs: Date.UTC(2031, 2, 4),
  });
});
