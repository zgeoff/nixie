import type { ChecklistItem } from './types';

// Position in the stored list gives each item its permanent number. Group items only for display.
export function renderChecklist(items: readonly ChecklistItem[], includeChecked: boolean): string {
  const groups = new Map<string, string[]>([['', []]]);

  for (const [index, item] of items.entries()) {
    if (item.checked && !includeChecked) {
      continue;
    }

    const heading = item.section ?? '';
    const lines = groups.get(heading) ?? [];
    const detail = item.note === undefined ? '' : `\n  ${item.note}`;

    lines.push(`- [${item.checked ? 'x' : ' '}] ${String(index + 1)}. ${item.text}${detail}`);
    groups.set(heading, lines);
  }

  return [...groups]
    .filter(([, lines]) => lines.length > 0)
    .map(([heading, lines]) => (heading === '' ? lines : [`## ${heading}`, ...lines]).join('\n'))
    .join('\n\n');
}
