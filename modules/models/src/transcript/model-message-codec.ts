import { defineRecordCodec } from '@heynixie/log/records';
import { answerMessageSchema } from '@heynixie/wire/loop';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';
import { storedCallUsageSchema } from './stored-call-usage-schema';

// A model's answer to one request. The message itself, with each call's ID, name and input, sits
// in the erasable fields, because the model wrote all of it.
export const modelMessageCodec = defineRecordCodec(
  'model.message',
  z.object({
    ...modelFieldsShape,

    // the sequence of its model.request_started record
    request: z.int().nonnegative(),
    stop: z.enum(['end', 'calls', 'output_cap', 'refusal']),
    calls: z.int().nonnegative(),
    usage: storedCallUsageSchema,

    // set when the guest reported no usage
    isEstimated: z.literal(true).exactOptional(),
  }),
);

export const messageFieldsSchema = z.object({ message: answerMessageSchema });
