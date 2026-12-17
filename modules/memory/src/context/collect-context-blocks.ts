import type { SubjectRef } from '@heynixie/kernel';
import { MEMORY_ITEM_TYPE } from '../constants.ts';
import type { MemorySubject, RecalledItem } from '../types.ts';
import { toContextMark } from './to-context-mark.ts';

export interface MemoryContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];
  readonly marks: readonly string[];
}

export interface ContextItems {
  readonly pinned: readonly RecalledItem[];
  readonly triggered: readonly RecalledItem[];
}

// One block for the pinned items and one for the items that match the turn, each line naming the
// item's short ID and version so the model can edit it. Each item is a source, so forgetting it
// erases the transcript's copy, and each line's mark names the version it holds.
export function collectContextBlocks(output: ContextItems): readonly MemoryContextBlock[] {
  return [
    { title: 'Pinned memory', items: output.pinned },
    { title: 'Memory that may bear on this turn', items: output.triggered },
  ]
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      title: group.title,
      text: group.items.map((item) => formatLine(item)).join('\n'),
      sources: group.items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID })),
      marks: group.items.map((item) => toContextMark(item.itemID, item.version)),
    }));
}

const subjectLabels: Readonly<Record<MemorySubject, string>> = {
  owner: 'about the owner',
  shared: 'shared',
  self: 'about you',
};

function formatLine(item: RecalledItem): string {
  const author = item.provenance === 'owner' ? '' : ', written by the assistant';

  return `[${item.shortID} v${item.version}, ${subjectLabels[item.subject]}${author}] ${item.text}`;
}
