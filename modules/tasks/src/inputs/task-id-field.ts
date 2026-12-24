import { field } from '@heynixie/kernel';

export const taskIDField = field
  .id('tasks.task')
  .describe('The task ID, as tasks_create or tasks_list gives it.');
