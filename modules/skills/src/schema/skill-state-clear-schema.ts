import { z } from 'zod';

// What the event of a retired or a restored skill says in the clear. An import carries over neither.
export const skillStateClearSchema = z.object({
  // the action that made the change
  actionID: z.string().optional(),

  // whether the user approved it on a card
  isAsked: z.boolean().optional(),
});

export type SkillStateClear = z.infer<typeof skillStateClearSchema>;
