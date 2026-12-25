import { expectTypeOf, test } from 'bun:test';
import type { CreateTasksOptions } from './types.ts';

test('#createTasks takes no options that leave out the rules of a task', () => {
  expectTypeOf<Omit<CreateTasksOptions, 'rules'>>().not.toExtend<CreateTasksOptions>();
  expectTypeOf<null>().toExtend<CreateTasksOptions['rules']>();
});
