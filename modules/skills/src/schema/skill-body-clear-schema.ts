import { z } from 'zod';

// What the event of a written version says in the clear. It holds IDs and marks, and no words.
export const skillBodyClearSchema = z
  .object({
    // A version can have a known author without a recorded action.
    actionID: z.string().nullable(),

    // whether the user approved it on a card, and so saw the words there
    isAsked: z.boolean(),

    // whether no skill had the name before
    isNew: z.boolean(),
  })
  .refine((change) => change.actionID !== null || (!change.isAsked && !change.isNew), {
    path: ['actionID'],
  });

export type SkillBodyClear = z.infer<typeof skillBodyClearSchema>;
