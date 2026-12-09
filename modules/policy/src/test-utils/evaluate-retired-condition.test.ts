import { expect, test } from 'bun:test';
import { buildRuleCall } from './build-rule-call';
import { evaluateRetiredCondition } from './evaluate-retired-condition';

test('it reads the task definition ID of a task run as definition', () => {
  const call = buildRuleCall({ context: 'task', task: 'tidy-downloads' });

  expect(evaluateRetiredCondition('definition == "tidy-downloads"', call)).toStrictEqual({
    kind: 'true',
  });
});

test('it refuses a loop body that reads the global, as the condition check of the release before did', () => {
  const call = buildRuleCall({ context: 'task', task: 'tidy-downloads', effects: ['delete'] });

  expect(evaluateRetiredCondition('effects.exists(x, x == definition)', call)).toStrictEqual({
    kind: 'error',
    code: 'condition_invalid',
  });
});

test('it refuses a condition that reads task, which the release before did not declare', () => {
  const call = buildRuleCall({ context: 'task', task: 'tidy-downloads' });

  expect(evaluateRetiredCondition('task == "tidy-downloads"', call)).toStrictEqual({
    kind: 'error',
    code: 'condition_invalid',
  });
});
