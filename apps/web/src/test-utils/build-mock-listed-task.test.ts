import { expect, test } from 'bun:test';
import { contract } from '@heynixie/contract';
import { findOnlySchema } from '@heynixie/contract/test-utils';
import { buildMockListedTask } from './build-mock-listed-task';

test('it builds a waiting task with no actions that the task list output accepts', () => {
  const task = buildMockListedTask();

  const parsed = findOnlySchema(contract.tasks.list['~orpc'].outputSchemas, 'tasks.list')?.[
    '~standard'
  ].validate({
    readAtSequence: 0,
    tasks: [task],
    changesAt: null,
  });

  expect(parsed).toStrictEqual({
    value: { readAtSequence: 0, tasks: [task], changesAt: null },
  });
});

test('it keeps the fields a test gives', () => {
  expect(
    buildMockListedTask({ name: 'Garden plan', state: 'paused', taskID: 'k3vq8m2xpa' }),
  ).toMatchObject({ name: 'Garden plan', state: 'paused', taskID: 'k3vq8m2xpa' });
});
