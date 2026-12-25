import type { NoteLine } from './build-note-lines.ts';

// One line for each tag, so the user can change one. An empty list says that the tags go.
export function collectTagLines(tags: readonly string[] | undefined): readonly NoteLine[] {
  if (tags === undefined) {
    return [];
  }

  return tags.length === 0
    ? [{ label: 'Tags', value: 'none' }]
    : tags.map((tag, index) => ({
        label: `Tag ${String(index + 1)}`,
        value: tag,
        path: ['tags', index],
      }));
}
