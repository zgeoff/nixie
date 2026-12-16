import { expect, test } from 'bun:test';
import { buildMockRuleNames } from './build-mock-rule-names';

test('it names the task operations among the assistant operations', () => {
  const names = buildMockRuleNames();

  expect([...names.taskOperations]).toSatisfyAll((operation: string) =>
    names.operations.has(operation),
  );
});
