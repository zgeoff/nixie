import { ITEM_SUBJECT_TYPE } from '../constants.ts';
import type { ContextOutput, MemorySubject, RecalledItem } from '../types.ts';

export interface ContextBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly { readonly type: string; readonly id: string }[];
}

// One block for the pinned items and one for the items that match the turn, each line naming the
// item's short ID and version so the model can edit it. Each item is a source, so forgetting it
// erases the transcript's copy.
export function collectContextBlocks(output: ContextOutput): readonly ContextBlock[] {
  return [
    { title: 'Pinned memory', items: output.pinned },
    { title: 'Memory that may bear on this turn', items: output.triggered },
  ]
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      title: group.title,
      text: group.items.map((item) => toLine(item)).join('\n'),
      sources: group.items.map((item) => ({ type: ITEM_SUBJECT_TYPE, id: item.itemID })),
    }));
}

const subjectLabels: Readonly<Record<MemorySubject, string>> = {
  owner: 'about the owner',
  shared: 'shared',
  self: 'about you',
};

function toLine(item: RecalledItem): string {
  const author = item.provenance === 'owner' ? '' : ', written by the assistant';

  return `[${item.shortID} v${item.version}, ${subjectLabels[item.subject]}${author}] ${item.text}`;
}
