import { formatSubjectHeading } from '../topics/format-subject-heading.ts';
import { groupBySubject } from '../topics/group-by-subject.ts';
import type { RecalledItem } from '../types.ts';
import { renderMemoryItem } from './render-memory-item.ts';
import type { MemoryView } from './render-memory-item.ts';

// The items under the heading of what each is about, in the order given.
export function renderSubjectGroups(
  items: readonly RecalledItem[],
  view: MemoryView,
): readonly string[] {
  const lines: string[] = [];

  const rows = items.map((item) => ({
    item,
    subject: item.subject,
    aboutName: item.about ?? null,
  }));

  for (const group of groupBySubject(rows)) {
    lines.push(
      formatSubjectHeading(group.subject, view.ownerName, group.about),
      ...group.held.flatMap((row) => renderMemoryItem(row.item, view)),
    );
  }

  return lines;
}
