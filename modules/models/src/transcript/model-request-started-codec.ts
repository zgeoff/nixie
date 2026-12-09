import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { modelFieldsShape } from '../session/model-fields-shape';

// One request a step sends a model, written before the request leaves. It holds no text.
export const modelRequestStartedCodec = defineRecordCodec(
  'model.request_started',
  z.object({
    ...modelFieldsShape,
    purpose: z.enum(['turn', 'compaction']),
    stepKey: z.string(),

    // the hash and the UTF-8 byte count of the serialized input
    inputHash: z.hash('sha256'),
    inputBytes: z.int().nonnegative(),
  }),
);
