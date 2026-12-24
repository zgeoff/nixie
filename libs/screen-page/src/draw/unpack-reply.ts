import { z } from 'zod';

export const unpackReply = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unpacked') }),
  z.object({ kind: z.literal('refused'), reason: z.string() }),
]);

export type UnpackReply = z.infer<typeof unpackReply>;
