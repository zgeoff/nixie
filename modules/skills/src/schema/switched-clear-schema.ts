import { z } from 'zod';

// One press of the switch of a name: every skill that had the name then, and whether it is on.
export const switchedClearSchema = z.object({
  isOn: z.boolean(),
  skillIDs: z.array(z.string()),
});

export type SwitchedClear = z.infer<typeof switchedClearSchema>;
