import { taskMessageKindSchema } from '@heynixie/contract';
import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const taskMessageCodec = defineRecordCodec(
  'task_message',
  z.object({
    messageID: z.string(),
    from: z.string(),
    to: z.string(),
    kind: taskMessageKindSchema,
    replyTo: z.string().nullable(),

    // a record from before nixie dropped the field holds the event IDs that asked
    onBehalfOf: z.string().array().exactOptional(),
    hop: z.int(),
    hopLimit: z.int(),
    wake: z.boolean(),
    woke: z.boolean(),
    opensWait: z.boolean().nullable().default(null),
    source: z.string(),
    outside: z.boolean().exactOptional(),
  }),
);
