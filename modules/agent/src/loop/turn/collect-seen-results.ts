import type { SubjectRef } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import { collectMovedTurn } from './collect-moved-turn.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { collectOpenTurn } from './pick-step.ts';

export interface SeenResults {
  readonly seen: readonly SubjectRef[];
  readonly seenItems: readonly string[];
}

// The sources and shown items the next request still carries, after the last summary or renewal, with the
// turn that a renewal moved to another model, outside a quiet wake's turn and not erased: of a tool use that ran or a gate stopped, and of each message.
// An asked, denied or failed tool use delivered nothing.
export function collectSeenResults(records: readonly LoopRecord[]): SeenResults {
  const kept = dropOmittedTurns(records);

  const index = kept.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = kept[index];

  const moved =
    opening?.kind === 'renewed' && opening.reason === 'model'
      ? collectMovedTurn(collectOpenTurn(kept.slice(0, index)))
      : [];

  const carried = [...moved, ...kept.slice(index + 1)];
  const reply = carried.findLast((record) => record.kind === 'message');
  const window = carried.filter((record) => !record.erased);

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

  const shown = held.filter((record) => reply === undefined || record.seq < reply.seq);

  return {
    seen: held.flatMap((record) => record.sources),
    seenItems: [...messageItems, ...shown.flatMap((record) => record.shownItems)],
  };
}
