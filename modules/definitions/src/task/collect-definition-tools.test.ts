import { expect, test } from 'bun:test';
import { collectDefinitionTools } from './collect-definition-tools';

test.each([
  ['no list', undefined, ['task.list', 'task.message', 'task.report', 'time.now']],
  [
    'a list without the base tools',
    ['code.run'],
    ['task.list', 'task.message', 'task.report', 'code.run'],
  ],
  [
    'a list with the SDK name of a base tool',
    ['mcp__nixie__task_list', 'code.run'],
    ['task.list', 'task.message', 'task.report', 'code.run'],
  ],
  [
    'a list with a base tool',
    ['task.message', 'time.now'],
    ['task.list', 'task.message', 'task.report', 'time.now'],
  ],
])('it gives a definition with %s the base tools first', (_case, listed, tools) => {
  expect(collectDefinitionTools(listed)).toStrictEqual(tools);
});
