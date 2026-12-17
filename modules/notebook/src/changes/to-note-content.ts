import type { NoteContent } from '../types.ts';

export interface ContentDraft {
  readonly title: string;
  readonly body: string;
  readonly tags?: readonly string[] | undefined;
  readonly isPrivate?: boolean | undefined;
}

// The content a note keeps: the title trimmed, and tags trimmed, lowercased and without repeats,
// so find can match them exactly.
export function toNoteContent(draft: ContentDraft): NoteContent {
  return {
    title: draft.title.trim(),
    body: draft.body,
    tags: [...new Set((draft.tags ?? []).map((tag) => tag.trim().toLowerCase()))],
    isPrivate: draft.isPrivate ?? false,
  };
}
