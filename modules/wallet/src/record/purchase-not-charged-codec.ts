import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The user's note that the bank never charged an unconfirmed purchase
export const purchaseNotChargedCodec = defineRecordCodec(
  'purchase.not_charged',
  z.object({ purchase: z.string() }),
);
