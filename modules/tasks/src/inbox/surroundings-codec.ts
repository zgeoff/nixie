import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const surroundingsCodec = defineRecordCodec(
  'conversation.surroundings',
  z.object({
    hasCompany: z.boolean(),
    version: z.int().positive(),
  }),
);
