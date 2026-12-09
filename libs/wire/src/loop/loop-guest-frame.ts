import { z } from 'zod';
import { answerShape, failedShape } from './model-answer';

// `request` names the request frame that the answer answers.
export const loopGuestFrameSchema = z.discriminatedUnion('type', [
  z.object({ request: z.int().nonnegative(), ...answerShape }),
  z.object({ request: z.int().nonnegative(), ...failedShape }),
]);

export type LoopGuestFrame = z.output<typeof loopGuestFrameSchema>;
