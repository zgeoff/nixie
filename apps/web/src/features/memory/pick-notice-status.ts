import type { ItemNotice, MovedNotice } from './types.ts';

export type NoticeStatus = 'open' | 'undone' | 'retired' | 'changed' | 'gone';

// What the owner can still do with a notice: undo it while the item is as the change left it.
export function pickNoticeStatus(
  notice: Pick<ItemNotice, 'change' | 'state' | 'text' | 'undo'>,
): NoticeStatus {
  if (notice.text === null) {
    return 'gone';
  }

  if (notice.undo === 'changed-since') {
    return notice.state === 'retired' && notice.change !== 'retired' ? 'retired' : 'changed';
  }

  return notice.undo === 'undone' ? 'undone' : 'open';
}

export function pickMoveStatus(notice: Pick<MovedNotice, 'undo'>): 'open' | 'undone' | 'changed' {
  if (notice.undo === 'changed-since') {
    return 'changed';
  }

  return notice.undo === 'undone' ? 'undone' : 'open';
}
