import { triggerSchema } from '@heynixie/contract';
import type { ArmedRow } from '@heynixie/triggers/source';

// The armed one-time reminder to unload the kiln at 00:05 UTC, over the fields a test sets.
export function buildTestArmedRow(overrides: Partial<ArmedRow>): ArmedRow {
  return {
    definitionID: 'reminder:kiln',
    definitionHash: 'hash-kiln',
    target: 'conversation',
    trigger: triggerSchema.parse({ at: '2027-03-09T00:05:00.000Z' }),
    after: 0,
    hold: null,
    ...overrides,
  };
}
