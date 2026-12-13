import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const skillsRetiredCodec = defineRecordCodec(
  'skills.retired',
  z.object({
    approvalID: z.string(),
    name: z.string(),
    skillHash: z.string(),
    callID: z.string(),
  }),
);
