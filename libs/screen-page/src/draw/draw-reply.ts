import { z } from 'zod';
import { drawnPageErrors } from './drawn-page-errors.ts';

export const drawReply = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('drawn'), errors: drawnPageErrors }),
  z.object({ kind: z.literal('failed'), reason: z.string() }),
]);

export type DrawReply = z.infer<typeof drawReply>;
