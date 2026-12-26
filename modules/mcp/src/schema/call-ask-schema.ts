import { z } from 'zod';
import { toolVersionSchema } from './tool-version-schema.ts';

export const callAskSchema = z.discriminatedUnion('kind', [
  // Whether the call may go to the tool as it is now.
  z.object({ kind: z.literal('changed'), version: toolVersionSchema }),

  // Whether the call did its work, because the server's answer to it doesn't say so.
  z.object({ kind: z.literal('answered') }),
]);
