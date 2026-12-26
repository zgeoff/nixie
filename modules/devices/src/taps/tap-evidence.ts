import { z } from 'zod';

// What a presence carries. The kernel stores it with the action and never reads it.
export const tapEvidence = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tap'), passkeyID: z.string(), lockNumber: z.int() }),
  z.object({
    kind: z.literal('window'),
    passkeyID: z.string(),
    lockNumber: z.int(),
    untilMs: z.int(),
  }),
]);

export type TapEvidence = z.output<typeof tapEvidence>;
