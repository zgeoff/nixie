import { expect, test } from 'bun:test';
import type { JsonValue } from '@heynixie/kernel';
import { writeStoryTask } from './write-story-task.ts';

test('it creates the task it is given, and returns its ID', async () => {
  const acted: [string, JsonValue][] = [];

  const nixie = {
    act: (operation: string, input: JsonValue) => {
      acted.push([operation, input]);

      return Promise.resolve({ kind: 'created', taskID: 'task-1' });
    },
  };

  const taskID = await writeStoryTask(nixie, { name: 'Rake the leaves' });

  expect({ taskID, acted }).toStrictEqual({
    taskID: 'task-1',
    acted: [['tasks.create', { name: 'Rake the leaves' }]],
  });
});
