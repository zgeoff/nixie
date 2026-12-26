import type { LoopRecord } from '../state/types.ts';

// Whether a run whose unread messages were all forgotten has nothing left to do: it opened no turn,
// or its last one finished. A run that the user interrupted waits for them, so it isn't over.
export function isRunOver(records: readonly LoopRecord[], scopeID: string): boolean {
  const opened = new Set(
    records.flatMap((record) =>
      record.kind === 'input' && record.scopeID === scopeID ? [record.turnID] : [],
    ),
  );

  const ended = records.findLast(
    (record) => record.kind === 'turn-ended' && opened.has(record.turnID),
  );

  return ended?.kind === 'turn-ended' ? ended.outcome === 'finished' : opened.size === 0;
}
