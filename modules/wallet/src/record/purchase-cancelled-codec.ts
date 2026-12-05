import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The assistant's note that it cancelled a repeating purchase on the merchant's site
export const purchaseCancelledCodec = defineRecordCodec(
  'purchase.cancelled',
  z.object({ purchase: z.string() }),
);
