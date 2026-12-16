import type { MemoryNotice } from '../types.ts';

export type NoticeStatus = 'open' | 'undone' | 'retired' | 'changed' | 'gone';

// What the owner can still do with a notice: undo it while the item is as the change left it.
export function pickNoticeStatus(
  notice: Pick<MemoryNotice, 'change' | 'state' | 'text' | 'undo'>,
): NoticeStatus {
  if (notice.text === null) {
    return 'gone';
  }

  if (notice.undo === 'undone') {
    return 'undone';
  }

  if (notice.undo === 'available') {
    return 'open';
  }

  return notice.state === 'retired' && notice.change !== 'retired' ? 'retired' : 'changed';
}
