import type { PinnedItems } from '../operations/reads/read-pinned-items.ts';
import { formatUnreadPin } from './format-unread-pin.ts';
import type { MemoryView } from './render-memory-item.ts';
import { renderSubjectGroups } from './render-subject-groups.ts';

export function renderPinnedMemory(items: PinnedItems, view: MemoryView): string | null {
  if (items.pinned.length === 0 && items.unread.length === 0) {
    return null;
  }

  return [
    'From your memory, things you always keep in mind, as they stood when this session opened.',
    ...renderSubjectGroups(items.pinned, view),
    ...items.unread.map((item) => formatUnreadPin(item.shortID)),
  ].join('\n');
}
