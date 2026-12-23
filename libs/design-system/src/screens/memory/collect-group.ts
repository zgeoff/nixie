import { match } from 'ts-pattern';
import type { Day, MemoryGroup, RememberedMemory } from './types.ts';

const WEEK_MS = 7 * 86_400_000;

export function collectGroup(
  memories: readonly RememberedMemory[],
  group: MemoryGroup,
  today: Day,
): RememberedMemory[] {
  const month = today.slice(0, 7);
  const known = memories.filter((memory) => !memory.isPutAway);

  return match(group)
    .with('ending', () => known.filter((memory) => memory.endsAt?.startsWith(month) === true))
    .with('guesses', () => known.filter((memory) => memory.source === 'guess'))
    .with('kept', () => known.filter((memory) => memory.isKept))
    .with('new', () =>
      known.filter((memory) => Date.parse(today) - Date.parse(memory.learnedAt) < WEEK_MS),
    )
    .with('putAway', () => memories.filter((memory) => memory.isPutAway))
    .with('resting', () => known.filter((memory) => memory.usedAt < month))
    .exhaustive();
}
