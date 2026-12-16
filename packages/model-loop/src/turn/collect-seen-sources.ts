import type { Ref } from '@heynixie/core';
import type { LoopRecord } from '../state/types.ts';

// The sources of the results the model still holds: since the last compaction, not erased, and from
// a call that ran or a gate stopped. A held, denied or failed call delivered nothing.
export function collectSeenSources(records: readonly LoopRecord[]): readonly Ref[] {
  const start = records.findLastIndex((record) => record.kind === 'compacted') + 1;

  return records
    .slice(start)
    .flatMap((record) =>
      record.kind === 'call-ended' &&
      !record.erased &&
      (record.outcome === 'done' || record.outcome === 'gated')
        ? record.sources
        : [],
    );
}
