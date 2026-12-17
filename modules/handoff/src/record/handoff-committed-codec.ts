import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { HandoffRecordKind } from './handoff-record-kind';

const sourceDigestsSchema = z.object({ 'nixie.db': z.string(), 'keys.db': z.string() });

const passedOverSchema = z.object({
  definitionID: z.string(),
  reason: z.enum(['not-a-reminder', 'recurring', 'spent']),
});

const keysSchema = z.array(z.string());
const passedOverListSchema = z.array(passedOverSchema);

// Holds IDs, keys and digests only, so it is written in clear.
export const handoffCommittedCodec = defineRecordCodec(
  'handoff.committed' satisfies HandoffRecordKind,
  z.object({
    // the folder name the takeover published the copy under, so a staging folder never starts
    target: z.string(),
    sourceDigests: sourceDigestsSchema,
    sourceHead: z.int().nonnegative(),
    taken: keysSchema,
    passedOver: passedOverListSchema,
  }),
);
