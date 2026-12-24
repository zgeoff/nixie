import { z } from 'zod';

export const listRemindersInput = z.strictObject(
  {
    include: z
      .enum(['upcoming', 'all'], { error: "set include to 'upcoming' or 'all'" })
      .optional()
      .describe(
        'upcoming (the default) for reminders still to come, or all to add those that came or were cancelled.',
      ),
  },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `remove ${issue.keys.join(', ')}; list takes only include`
        : undefined,
  },
);
