import { MEMORY_SUBJECTS } from '../constants.ts';
import { formatSubjectHeading } from '../topics/format-subject-heading.ts';
import type { RecalledItem } from '../types.ts';
import { renderMemoryItem } from './render-memory-item.ts';
import type { MemoryView } from './render-memory-item.ts';

// The items under the heading of what each is about, in the order given.
export function renderSubjectGroups(
  items: readonly RecalledItem[],
  view: MemoryView,
): readonly string[] {
  const lines: string[] = [];

  for (const subject of MEMORY_SUBJECTS) {
    const group = items.filter((item) => item.subject === subject);

    if (group.length > 0) {
      lines.push(
        formatSubjectHeading(subject, view.ownerName),
        ...group.flatMap((item) => renderMemoryItem(item, view)),
      );
    }
  }

  return lines;
}
