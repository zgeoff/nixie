import type { MemoryNotice } from '../types.ts';

// The one line a group of notices shows, as v1 wrote it: Remembered 2 things, Retired 1 thing.
export function formatNoticeSummary(notices: readonly Pick<MemoryNotice, 'change'>[]): string {
  const count = (changes: readonly MemoryNotice['change'][]): number =>
    notices.filter((notice) => changes.includes(notice.change)).length;

  return [
    formatCount('Remembered', count(['remembered'])),
    formatCount('Edited', count(['edited'])),
    formatCount('Retired', count(['retired'])),
    formatCount('Restored', count(['restored'])),
    formatCount('Updated', count(['pinned', 'unpinned'])),
  ]
    .filter((part) => part !== null)
    .join(', ');
}

function formatCount(verb: string, count: number): string | null {
  if (count === 0) {
    return null;
  }

  return `${verb} ${String(count)} ${count === 1 ? 'thing' : 'things'}`;
}
