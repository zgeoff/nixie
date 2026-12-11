import type { TasksContext } from '@heynixie/tasks/task';
import { seedTaskEndInvalidation } from './seed-task-end-invalidation';

export interface InvalidationSeederDeps {
  readonly context: Pick<TasksContext, 'log' | 'definitions'>;
}

export function buildInvalidationSeeder(deps: InvalidationSeederDeps) {
  return {
    taskEndInvalidation: (taskID: string) => seedTaskEndInvalidation(deps.context, taskID),
  };
}
