import { z } from 'zod';
import type { PayloadRead } from '../../core-tier/types.ts';
import type { ActionRecord } from '../../types.ts';

const SUMMARY_FIELD = z.object({ label: z.string(), value: z.string() });
const SUMMARY = z.object({ sentence: z.string(), fields: z.array(SUMMARY_FIELD) });

// A summary the log no longer holds, one kept from this reader, or a damaged one reads as none.
export function parseSummary(read: PayloadRead | null | undefined): ActionRecord['summary'] {
  return read?.kind === 'present' ? (SUMMARY.safeParse(read.payload).data ?? null) : null;
}
