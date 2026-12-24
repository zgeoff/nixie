import type { LoopRecord } from '../state/types.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';

// The names of the tools that the newest transcript carried in, then of those that its results loaded.
// They come from the clear part of each record, so they outlive its words.
export function collectLoadedNames(records: readonly LoopRecord[]): readonly string[] {
  const kept = dropOmittedTurns(records);
  const index = kept.findLastIndex((record) => record.kind === 'opened');
  const opened = kept[index];

  if (opened?.kind !== 'opened') {
    return [];
  }

  const loads = kept
    .slice(index + 1)
    .flatMap((record) => (record.kind === 'tool-use-ended' ? record.loads : []));

  return [...new Set([...opened.carried, ...loads])];
}
