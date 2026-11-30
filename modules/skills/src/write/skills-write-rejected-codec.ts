import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const skillsWriteRejectedCodec = defineRecordCodec(
  'skills.write_rejected',
  z.object({ proposalID: z.string(), identityID: z.string().exactOptional() }),
);
