import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const spendProviderClearedCodec = defineRecordCodec(
  'spend.provider_cleared',
  z.object({ provider: z.string(), reason: z.enum(['reset', 'raised', 'corrected']) }),
);
