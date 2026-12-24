import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The messages whose copy the open turn lost. A forget of a file takes the copy of a message that names
// it and leaves the message, so a rebuild reads the message again.
export function collectLostMessageIDs(records: readonly LoopRecord[]): ReadonlySet<string> {
  const turn = collectOpenTurn(records)?.records ?? [];

  return new Set(
    turn.flatMap((record) =>
      record.kind === 'input' && !record.wake && record.erased ? [record.messageID] : [],
    ),
  );
}
