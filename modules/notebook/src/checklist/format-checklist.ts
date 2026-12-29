import type { ChecklistItem } from '../types.ts';

export interface ChecklistFormat {
  readonly includesChecked: boolean;
}

// The checklist as Markdown. An item's place in the list is its number for good, and items group
// under their section only here.
export function formatChecklist(items: readonly ChecklistItem[], format: ChecklistFormat): string {
  const groups = new Map<string | null, string[]>([[null, []]]);

  for (const [index, item] of items.entries()) {
    if (item.isRemoved === true || (item.isChecked && !format.includesChecked)) {
      continue;
    }

    const lines = groups.get(item.section) ?? [];
    const detail = item.detail === null ? '' : `\n  ${item.detail}`;

    lines.push(`- [${item.isChecked ? 'x' : ' '}] ${String(index + 1)}. ${item.text}${detail}`);
    groups.set(item.section, lines);
  }

  return [...groups]
    .filter(([, lines]) => lines.length > 0)
    .map(([section, lines]) => (section === null ? lines : [`## ${section}`, ...lines]).join('\n'))
    .join('\n\n');
}
