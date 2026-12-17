import type { NoteContent } from '../types.ts';

// What a find looks for: text trimmed, and a tag trimmed and lowercased.
export interface ContentQuery {
  readonly text?: string | undefined;
  readonly tag?: string | undefined;
}

// text matches the title, body or a tag without regard to case; tag matches one whole tag without
// regard to case, since an imported note keeps its tags as the earlier install wrote them. A
// forgotten note has no content, so it matches only a query with neither.
export function isContentMatched(query: ContentQuery, content: NoteContent | null): boolean {
  if (query.text === undefined && query.tag === undefined) {
    return true;
  }

  if (content === null) {
    return false;
  }

  const tags = content.tags.map((tag) => tag.toLowerCase());

  if (query.tag !== undefined && !tags.includes(query.tag)) {
    return false;
  }

  if (query.text === undefined) {
    return true;
  }

  const text = query.text.toLowerCase();

  return [content.title, content.body, ...tags].some((field) => field.toLowerCase().includes(text));
}
