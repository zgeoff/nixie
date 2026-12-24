import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseTaskRuleClear } from './parse-task-rule-clear.ts';

test("it reads today's shape, and drops a field it does not know", () => {
  const clear = parseTaskRuleClear({
    taskType: 'tasks.task',
    taskID: 't-1',
    actionID: 'a-1',
    change: 'added',
    version: 1,
    stale: true,
  });

  expect(clear).toStrictEqual({
    taskType: 'tasks.task',
    taskID: 't-1',
    actionID: 'a-1',
    change: 'added',
    version: 1,
  });
});

test.each([
  [{ taskID: 't-1', actionID: 'a-1', change: 'added', version: 1 }, 'taskType'],
  [{ taskType: 'tasks.task', actionID: 'a-1', change: 'added', version: 1 }, 'taskID'],
  [{ taskType: 'tasks.task', taskID: 't-1', change: 'added', version: 1 }, 'actionID'],
  [
    { taskType: 'tasks.task', taskID: 't-1', actionID: 'a-1', change: 'burned', version: 1 },
    'change',
  ],
  [
    { taskType: 'tasks.task', taskID: 't-1', actionID: 'a-1', change: 'excepted', version: 0 },
    'version',
  ],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseTaskRuleClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.task-rule-written has no usable ${field}`,
  );
});
