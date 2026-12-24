import type { CoveredItem } from '../types.ts';
import type { ToldNotice } from './pick-covered.ts';

// The items that the last notice alerts you to and that no browser has got yet, while a push of it is
// still on its way.
export function pickUnheard(notice: ToldNotice | null): readonly CoveredItem[] {
  if (notice?.level !== 'alert' || !notice.pushes.includes('asked')) {
    return [];
  }

  return notice.pushes.includes('sent') ? [] : notice.covers.filter((item) => item.isNew);
}
