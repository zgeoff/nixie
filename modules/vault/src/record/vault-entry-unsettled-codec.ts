import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The entry waited longer than the config's pending_notice_after with no sign-in
export const vaultEntryUnsettledCodec = defineRecordCodec(
  'vault.entry_unsettled',
  z.object({ entryID: z.string() }),
);
