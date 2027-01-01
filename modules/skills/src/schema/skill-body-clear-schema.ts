import { z } from 'zod';

// What the event of a written version says in the clear. It holds IDs and marks, and no words.
export const skillBodyClearSchema = z.object({
  // the action that wrote it
  actionID: z.string(),

  // whether the user approved it on a card, and so saw the words there
  isAsked: z.boolean(),

  // whether no skill had the name before
  isNew: z.boolean(),
});

export type SkillBodyClear = z.infer<typeof skillBodyClearSchema>;
