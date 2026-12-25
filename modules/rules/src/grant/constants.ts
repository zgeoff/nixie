import { field } from '@heynixie/kernel';
import { z } from 'zod';

// The stored name says task, and the event holds a subject of any type.
export const TASK_RULE_WRITTEN_KIND = 'rules.task-rule-written';

export const grantInputSchema = z.strictObject({
  subject: field
    .subject()
    .describe(
      'The ID of the work the rules are for, such as tsk_4k2p, as the result that created or listed it gives it.',
    ),
});

export const grantOutputSchema = z.object({
  // the short ID of each rule the card added or changed
  rules: z.array(z.string()),
});

export const grantRefusalSchema = z.object({
  code: z.enum(['missing', 'nothing_to_change']),
  message: z.string(),
});
