import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// Written before the guest is asked to submit, so an attempt that a crash cut short with this
// record is an unknown outcome.
export const purchaseSubmittingCodec = defineRecordCodec(
  'purchase.submitting',
  z.object({
    actionID: z.string(),
    attempt: z.int(),

    // the short ID that purchase.recorded will carry
    purchase: z.string(),
  }),
);
