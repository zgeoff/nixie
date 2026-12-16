import type { V1FinishedErasure, V1Record } from '../types.ts';
import type { KeyState, LegacyForget } from './collect-key-states.ts';

// A record v1 forgot that had no key holds no sealed content, but its v1 columns still say what was
// forgotten, so it imports as erased at the forget, never as live history.
export function collectUnkeyedForgets(
  records: readonly V1Record[],
  erasures: readonly V1FinishedErasure[],
  legacyForgets: readonly LegacyForget[],
): ReadonlyMap<number, KeyState> {
  const forgets = new Map<number, KeyState>();

  for (const record of records) {
    if (record.keyID !== null) {
      continue;
    }

    const times = [
      ...erasures
        .filter(
          (erasure) =>
            erasure.kind === 'record' &&
            erasure.targetID === String(record.sequence) &&
            erasure.finishedSequence > record.sequence,
        )
        .map((erasure) => erasure.finishedAtMs),
      ...legacyForgets
        .filter(
          (forget) =>
            forget.recordSequence === record.sequence && forget.sequence > record.sequence,
        )
        .map((forget) => forget.atMs),
    ];

    if (times.length > 0) {
      forgets.set(record.sequence, { kind: 'forgotten', erasedAtMs: Math.min(...times) });
    }
  }

  return forgets;
}
