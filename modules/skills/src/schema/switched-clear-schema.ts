import { z } from 'zod';

// One press of the switch of a name: every skill that had the name then, and whether it is on.
export const switchedClearSchema = z.object({
  isOn: z.boolean(),
  skillIDs: z.array(z.string()),

  // The name of a skill that a feature brings, which has no ID. Absent for a skill that has one.
  included: z.string().optional(),
});

export type SwitchedClear = z.infer<typeof switchedClearSchema>;
