import { z } from 'zod';

const durationPattern = '^[1-9][0-9]*(ms|s|m|h|d)$';

export const wakeRuleInput = {
  wake: z
    .string()
    .exactOptional()
    .describe(
      'What to wake: conversation, or the ID of a task that has not ended, such as ' +
        't6m2k9p4xa. Leave it out to wake whatever made the call.',
    ),
  expires: z
    .string()
    .regex(new RegExp(durationPattern, 'u'))
    .exactOptional()
    .describe(
      'How long the rule lasts, from 1m, such as 30m or 7d. Leave it out for a rule ' +
        'that lasts until you cancel it, or until the task it wakes ends.',
    ),
  window: z
    .string()
    .regex(new RegExp(durationPattern, 'u'))
    .exactOptional()
    .describe(
      'The least time between 2 wakes, from 1m and no longer than expires, such as 15m. ' +
        'Leave it out for the usual window, 15m unless the deployment sets another, cut ' +
        'to expires when that is shorter.',
    ),
} as const;
