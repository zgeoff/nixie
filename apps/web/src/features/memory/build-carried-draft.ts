import type { MemoryDraft } from './build-memory-edit.ts';

// The draft on newer words: each field you left alone takes the newer words, and yours stay.
export function buildCarriedDraft(
  draft: MemoryDraft,
  held: MemoryDraft,
  next: MemoryDraft,
): MemoryDraft {
  return {
    text: draft.text === held.text ? next.text : draft.text,
    gist: draft.gist === held.gist ? next.gist : draft.gist,
    topic: draft.topic === held.topic ? next.topic : draft.topic,
    triggers: draft.triggers === held.triggers ? next.triggers : draft.triggers,
    until: draft.until === held.until ? next.until : draft.until,
  };
}
