import type { SubjectRef } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';

export interface SeenResults {
  readonly seen: readonly SubjectRef[];
  readonly seenItems: readonly string[];
}

// The sources and shown items the next request still carries, after the last summary or renewal, outside
// a quiet wake's turn and not erased: of a tool use that ran or a gate stopped, and of each message.
// An asked, denied or failed tool use delivered nothing.
export function collectSeenResults(records: readonly LoopRecord[]): SeenResults {
  const kept = dropOmittedTurns(records);

  const start =
    kept.findLastIndex((record) => record.kind === 'compacted' || record.kind === 'renewed') + 1;

  const window = kept.slice(start).filter((record) => !record.erased);

  const held = window
    .filter(
      (record) =>
        record.kind === 'tool-use-ended' &&
        (record.outcome === 'done' || record.outcome === 'sent' || record.outcome === 'gated'),
    )
    .flatMap((record) => (record.kind === 'tool-use-ended' ? [record] : []));

  const messageItems = window.flatMap((record) =>
    record.kind === 'input' && !record.wake ? (record.shownItems ?? []) : [],
  );

  return {
    seen: held.flatMap((record) => record.sources),
    seenItems: [...messageItems, ...held.flatMap((record) => record.shownItems)],
  };
}
