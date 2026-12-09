import { expect, test } from 'bun:test';
import { buildRuleCall } from './build-rule-call';
import { evaluateRetiredCondition } from './evaluate-retired-condition';

test('it reads the task definition ID of a task run as definition', () => {
  const call = buildRuleCall({ context: 'task', task: 'tidy-downloads' });

  expect(evaluateRetiredCondition('definition == "tidy-downloads"', call)).toStrictEqual({
    kind: 'true',
  });
});

test('it refuses a condition that reads task, which the release before did not declare', () => {
  const call = buildRuleCall({ context: 'task', task: 'tidy-downloads' });

  expect(evaluateRetiredCondition('task == "tidy-downloads"', call)).toStrictEqual({
    kind: 'error',
    code: 'condition_invalid',
  });
});
