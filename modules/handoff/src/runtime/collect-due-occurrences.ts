import type { TakenOccurrence } from '../types';

export function collectDueOccurrences(
  pending: readonly TakenOccurrence[],
  nowMs: number,
): readonly TakenOccurrence[] {
  return pending.filter((occurrence) => Date.parse(occurrence.dueAt) <= nowMs);
}
