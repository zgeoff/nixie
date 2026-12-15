import { z } from 'zod';

export const reminderToolParts = {
  scheduleDeclaration: {
    effects: ['schedule'],
    destinations: [],
    amount: null,
    content: [],
  },
  refusedOutput: z
    .looseObject({})
    .describe(
      'the code of the refusal, the field it is about, and a sentence that says what to change',
    ),
  triggerWords: 'the trigger in words, naming the zone',
  nextFires: z
    .array(z.string())
    .describe('the next 3 fires, in local time with the offset of the zone'),
} as const;
