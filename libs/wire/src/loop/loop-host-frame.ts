import { z } from 'zod';
import { loopTurnProfileSchema } from '../utils/loop-turn-profile';
import { frameInputSchema } from './frame-input';
import { jsonObjectSchema } from './json-object';

// `request` is the sequence of the request's model.request_started record. `output` is a JSON
// Schema that the answer's text must fit, which only the checker sets.
export const loopHostFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('request'),
    request: z.int().nonnegative(),
    profile: loopTurnProfileSchema,
    input: frameInputSchema,
    output: jsonObjectSchema.exactOptional(),
  }),
  z.object({ type: z.literal('abort'), request: z.int().nonnegative() }),
]);

export type LoopHostFrame = z.output<typeof loopHostFrameSchema>;
