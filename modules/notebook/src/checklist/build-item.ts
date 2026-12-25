import type { ChecklistItem } from '../types.ts';

export interface NewItem {
  readonly text: string;
  readonly detail?: string | undefined;
  readonly section?: string | undefined;
}

export function buildItem(item: NewItem): ChecklistItem {
  return {
    text: item.text,
    detail: item.detail ?? null,
    section: item.section ?? null,
    isChecked: false,
  };
}
