import type { FindNotesInput, NoteContent } from '../types.ts';

// text matches the title, body or a tag without regard to case; tag matches one tag exactly. A
// forgotten note has no content, so it matches only a query with neither.
export function isContentMatched(query: FindNotesInput, content: NoteContent | null): boolean {
  if (query.text === undefined && query.tag === undefined) {
    return true;
  }

  if (content === null) {
    return false;
  }

  if (query.tag !== undefined && !content.tags.includes(query.tag)) {
    return false;
  }

  if (query.text === undefined) {
    return true;
  }

  const text = query.text.toLowerCase();

  return [content.title, content.body, ...content.tags].some((field) =>
    field.toLowerCase().includes(text),
  );
}
