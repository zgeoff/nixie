import type { PayloadRead } from '../core-tier/types.ts';
import { ACTION_RULED } from './constants.ts';
import type { ActionPayloads } from './parse-action-payload.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';

// What a ruling keeps, or null for one that a forget erased or that can't be read.
export function parseStoredRuling(read: PayloadRead): ActionPayloads[typeof ACTION_RULED] | null {
  return read.kind === 'present'
    ? parseOrNull(() => parseActionPayload(ACTION_RULED, read.payload))
    : null;
}
