import { z } from 'zod';
import { modelCallUsageSchema } from '../frame/model-call-usage';
import { modelAPIErrorSchema } from '../frame/turn-outcome';
import { answerMessageSchema } from './answer-message';

export const stopSchema = z.enum(['end', 'calls', 'output_cap', 'refusal']);

export type Stop = z.output<typeof stopSchema>;

// An answer whose stream reported no usage holds none, and the host counts nothing for it, as it
// does for a failure.
export const answerShape = {
  type: z.literal('answer'),
  message: answerMessageSchema,
  stop: stopSchema,
  usage: modelCallUsageSchema.exactOptional(),
};

// invalid_request is a request the model API refuses as the caller's fault, such as too many
// images, and the host never sends its input again. The usage of a failure is what the stream
// reported before it ended.
export const failedShape = {
  type: z.literal('failed'),
  error: z.union([
    modelAPIErrorSchema,
    z.enum(['overflow', 'invalid_request', 'auth', 'aborted', 'guest']),
  ]),
  detail: z.string(),
  usage: modelCallUsageSchema.exactOptional(),
};

export const modelAnswerSchema = z.discriminatedUnion('type', [
  z.object(answerShape),
  z.object(failedShape),
]);

export type ModelAnswer = z.output<typeof modelAnswerSchema>;
