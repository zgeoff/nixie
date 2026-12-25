// Tags that match when case is ignored merge into one, and the first spelling stays.
export function collectMergedTags(tags: readonly string[]): string[] {
  const merged = new Map<string, string>();

  for (const tag of tags) {
    const key = tag.toLowerCase();

    if (!merged.has(key)) {
      merged.set(key, tag);
    }
  }

  return [...merged.values()];
}
