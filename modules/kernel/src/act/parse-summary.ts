import type { PayloadRead } from '../core-tier/types.ts';
import type { ActionRecord } from '../types.ts';
import { ACTION_DESCRIBED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';

// A summary the log no longer holds, a damaged one, or an old one with a line that kept only its
// label, reads as none.
export function parseSummary(read: PayloadRead | null | undefined): ActionRecord['summary'] {
  return read?.kind === 'present'
    ? parseOrNull(() => parseActionPayload(ACTION_DESCRIBED, read.payload))
    : null;
}
