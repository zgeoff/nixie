import type { InputOf } from '@heynixie/contract';
import type { MemoryItem } from './types.ts';

// The item with the words of an edit that nixie took, at the version nixie gave it.
export function applyMemoryEdit(
  item: MemoryItem,
  edit: InputOf<'memory.edit'>,
  version: number,
): MemoryItem {
  return {
    ...item,
    version,
    text: edit.text ?? item.text,
    gist: edit.gist ?? item.gist,
    topic: edit.topic ?? item.topic,
    triggers: edit.triggers ?? item.triggers,
    untilMs: edit.until === undefined ? item.untilMs : edit.until,
  };
}
