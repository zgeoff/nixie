import type { LoopRecord } from '../state/types.ts';
import type { LoopSettings } from '../types.ts';
import { findContextTokens } from './find-context-tokens.ts';

// The tokens left before compaction, once per transcript: when the newest answer's context has
// reached the heads-up share and not yet the threshold, and no heads-up has gone since the
// transcript last opened. Null otherwise.
export function findHeadsUp(
  records: readonly LoopRecord[],
  settings: Pick<LoopSettings, 'contextWindow' | 'compactionThreshold' | 'headsUp'>,
): number | null {
  const opening = records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const isSent = records.some(
    (record) => record.kind === 'heads-up' && (opening === undefined || record.seq > opening.seq),
  );

  const size = findContextTokens(records);

  if (isSent || size === null) {
    return null;
  }

  const threshold = Math.ceil(settings.compactionThreshold * settings.contextWindow);

  if (size < settings.headsUp * settings.contextWindow || size >= threshold) {
    return null;
  }

  return threshold - size;
}
