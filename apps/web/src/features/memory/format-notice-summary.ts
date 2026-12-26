import type { MemoryNotice, MovedNotice } from './types.ts';

// The one line a group of notices shows: Remembered 2 facts, Moved 15 facts from Places to Town.
export function formatNoticeSummary(notices: readonly MemoryNotice[]): string {
  const count = (changes: readonly MemoryNotice['change'][]): number =>
    notices.filter((notice) => changes.includes(notice.change)).length;

  const moves = notices.flatMap((notice) =>
    notice.change === 'moved' ? [formatMoveSummary(notice)] : [],
  );

  return [
    formatCount('Remembered', count(['remembered'])),
    formatCount('Edited', count(['edited'])),
    formatCount('Retired', count(['retired'])),
    formatCount('Restored', count(['restored'])),
    formatCount('Pinned', count(['pinned'])),
    formatCount('Unpinned', count(['unpinned'])),
    ...moves,
  ]
    .filter((part) => part !== null)
    .join(', ');
}

export function formatMoveSummary(notice: Pick<MovedNotice, 'items' | 'topics'>): string {
  const facts = formatFacts(notice.items);

  if (notice.topics === null) {
    return `Moved ${facts}`;
  }

  const from = notice.topics.from === null ? '' : ` from ${notice.topics.from}`;

  return `Moved ${facts}${from} to ${notice.topics.to}`;
}

function formatCount(verb: string, count: number): string | null {
  return count === 0 ? null : `${verb} ${formatFacts(count)}`;
}

function formatFacts(count: number): string {
  return `${String(count)} ${count === 1 ? 'fact' : 'facts'}`;
}
