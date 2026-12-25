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
    blocks: 0,
    stale: true,
  });

  expect(clear).toStrictEqual({
    taskType: 'tasks.task',
    taskID: 't-1',
    actionID: 'a-1',
    change: 'added',
    version: 1,
    blocks: 0,
    leavesSome: false,
  });
});

test.each([
  [{ taskID: 't-1', actionID: 'a-1', change: 'added', version: 1, blocks: 0 }, 'taskType'],
  [{ taskType: 'tasks.task', actionID: 'a-1', change: 'added', version: 1, blocks: 0 }, 'taskID'],
  [{ taskType: 'tasks.task', taskID: 't-1', change: 'added', version: 1, blocks: 0 }, 'actionID'],
  [
    {
      taskType: 'tasks.task',
      taskID: 't-1',
      actionID: 'a-1',
      change: 'burned',
      version: 1,
      blocks: 0,
    },
    'change',
  ],
  [
    {
      taskType: 'tasks.task',
      taskID: 't-1',
      actionID: 'a-1',
      change: 'excepted',
      version: 0,
      blocks: 1,
    },
    'version',
  ],
  [
    { taskType: 'tasks.task', taskID: 't-1', actionID: 'a-1', change: 'excepted', version: 1 },
    'blocks',
  ],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseTaskRuleClear(clear)).toThrowWithMessage(
    UnreadableEventError,
    `rules.task-rule-written has no usable ${field}`,
  );
});
