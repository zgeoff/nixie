import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const GRANT_TASK_OPERATION = 'rules.grant-task';
export const TASK_RULE_WRITTEN_KIND = 'rules.task-rule-written';

// The kinds of place whose spellings the rules bring into one form.
export const PLACE_KINDS = ['address', 'host', 'origin', 'payment-frame'];
export const OFFER_READ_LIMIT = 500;

// A task's rules are due to be asked for until you answer, and that is over.
export const TASK_OFFERED_KIND = 'rules.task-offered';
export const TASK_OFFER_CLOSED_KIND = 'rules.task-offer-closed';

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

export const takeBackTaskInputSchema = z.strictObject({
  grantActionID: field
    .id('kernel.action')
    .describe("The approved card's action, which gave the task its rules."),
});

export const takeBackTaskOutputSchema = z.object({
  // the short ID of each rule it retired, or took the card's exception out of
  takenBack: z.array(z.string()),

  // the rules that hold what the card wrote and stay, because they changed since or can't be read
  left: z.array(z.string()),
});
