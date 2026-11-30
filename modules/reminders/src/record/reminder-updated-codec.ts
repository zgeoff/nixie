import { defineRecordCodec } from '@heynixie/log/records';
import { storedTriggerSchema } from '@heynixie/triggers/source';
import { z } from 'zod';

export const reminderUpdatedCodec = defineRecordCodec(
  'reminder.updated',
  z.object({
    reminderID: z.string(),
    shortID: z.string(),
    hash: z.string(),
    trigger: storedTriggerSchema,
  }),
);
