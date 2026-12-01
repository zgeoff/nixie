import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const spendRouteClearedCodec = defineRecordCodec(
  'spend.route_cleared',
  z.object({ route: z.string(), reason: z.enum(['reset', 'raised', 'corrected']) }),
);
