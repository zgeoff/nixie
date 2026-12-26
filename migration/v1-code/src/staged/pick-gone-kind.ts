import type { JsonObject } from '@heynixie/events';
import type { GoneKind } from '../types.ts';

// The history import names a key gone with no v1 forget behind it as lost or discarded, in
// clear.v1.keyGone; an erased event with an erasure time and no keyGone was forgotten.
export function pickGoneKind(erasedAtMs: number | null, clear: JsonObject): GoneKind {
  const v1 = clear['v1'];

  const keyGone =
    typeof v1 === 'object' && v1 !== null && 'keyGone' in v1 ? v1['keyGone'] : undefined;

  if (keyGone === 'lost' || keyGone === 'discarded') {
    return keyGone;
  }

  return erasedAtMs === null ? 'lost' : 'forgotten';
}
