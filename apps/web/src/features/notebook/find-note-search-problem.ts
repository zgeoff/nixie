const queryMaxLength = 500;
const tagsMax = 10;
const tagMaxLength = 40;

// nixie refuses a longer search, more tags or a longer tag, so the page says so before it asks.
export function findNoteSearchProblem(query: string, tags: readonly string[]): string | null {
  if (query.length > queryMaxLength) {
    return `Search words can be at most ${String(queryMaxLength)} characters.`;
  }

  if (tags.length > tagsMax) {
    return `Search by at most ${String(tagsMax)} tags.`;
  }

  if (tags.some((tag) => tag.length > tagMaxLength)) {
    return `A tag can be at most ${String(tagMaxLength)} characters.`;
  }

  return null;
}
