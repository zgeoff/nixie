import { defineRecordCodec } from '@heynixie/log/records';
import { modelAPIErrorSchema } from '@heynixie/wire/loop';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';
import { storedCallUsageSchema } from './stored-call-usage-schema';

const errorSchema = z.union([
  modelAPIErrorSchema,
  z.enum(['overflow', 'invalid_request', 'auth', 'guest']),
]);

// A request that ended with no message. No text of it reaches a later input.
export const modelRequestEndedCodec = defineRecordCodec(
  'model.request_ended',
  z
    .object({
      ...modelFieldsShape,
      request: z.int().nonnegative(),
      outcome: z.enum(['interrupted', 'failed', 'aborted']),
      error: errorSchema.exactOptional(),
      usage: storedCallUsageSchema,

      // set when the guest reported no usage
      isEstimated: z.literal(true).exactOptional(),
    })
    .refine((payload) => (payload.outcome === 'failed') === (payload.error !== undefined), {
      path: ['error'],
      message: 'error is set when the outcome is failed, and only then',
    }),
);

// The detail of a failure is the guest's own text.
export const requestEndedFieldsSchema = z.object({ detail: z.string().exactOptional() });
