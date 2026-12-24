import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const TASK_RULE_WRITTEN_KIND = 'rules.task-rule-written';

export const grantTaskInputSchema = z.strictObject({
  taskID: field.id('tasks.task').describe('The task ID, as tasks_create or tasks_list gives it.'),
});

export const grantTaskOutputSchema = z.object({
  // the short ID of each rule the card added or changed
  rules: z.array(z.string()),
});

export const grantTaskRefusalSchema = z.object({
  code: z.enum(['missing', 'nothing_to_change']),
  message: z.string(),
});
