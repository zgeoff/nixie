import { z } from 'zod';

const unlisted = z.object({
  kind: z.literal('unlisted-target'),
  target: z.string(),
  targets: z.array(z.string()),
});

// Why an operation on a session can't go ahead, from what nixie's own store holds.
export const codingRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-service') }),
  z.object({ kind: z.literal('unknown-session') }),
  z.object({ kind: z.literal('not-followed') }),
  z.object({ kind: z.literal('still-starting') }),
  z.object({ kind: z.literal('has-ended') }),
  z.object({ kind: z.literal('already-followed') }),
  z.object({ kind: z.literal('still-followed') }),
  z.object({ kind: z.literal('already-closed') }),
  unlisted,
]);

export type CodingRefusal = z.infer<typeof codingRefusal>;
