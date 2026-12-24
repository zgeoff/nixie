import { z } from 'zod';

// What the event of a written version says in the clear. It holds IDs and marks, and no words.
export const skillBodyClearSchema = z.object({
  // the action that wrote it, or null for a version that an import carried over
  actionID: z.string().nullable(),

  // whether the user wrote the words, or changed them on the card
  isUserWorded: z.boolean(),

  // whether the user approved it on a card, and so saw the words there
  isAsked: z.boolean(),

  // whether it brought a retired skill back with new words
  isRevival: z.boolean(),

  // the version of another skill that was in force for the name until then
  follows: z.object({ skillID: z.string(), number: z.int().positive() }).nullable(),
});

export type SkillBodyClear = z.infer<typeof skillBodyClearSchema>;
