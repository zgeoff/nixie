import { v1RecordKinds } from '../source/v1-record-kinds.ts';
import type { V1Record } from '../types.ts';
import type { KeyState } from './collect-key-states.ts';

interface GapRecord {
  readonly sequence: number;
  readonly kind: string;
}

export interface HistoryGaps {
  // Records whose key is gone with no v1 erasure behind it; each keeps its place as an erased event.
  readonly missingKeys: readonly GapRecord[];

  // Records of a kind no supported v1 release registers; each imports as inert history.
  readonly unrecognisedKinds: readonly GapRecord[];
}

export function collectHistoryGaps(
  records: readonly V1Record[],
  keyStates: ReadonlyMap<number, KeyState>,
): HistoryGaps {
  return {
    missingKeys: records
      .filter((record) => keyStates.get(record.sequence)?.kind === 'lost')
      .map((record) => ({ sequence: record.sequence, kind: record.kind })),
    unrecognisedKinds: records
      .filter((record) => !v1RecordKinds.has(record.kind))
      .map((record) => ({ sequence: record.sequence, kind: record.kind })),
  };
}
