import type { StoredBody } from './build-memory-items.ts';

// Each cited subject once, in the order first cited.
export function collectUniqueSources(sources: StoredBody['sources']): StoredBody['sources'] {
  const byKey = new Map(sources.map((source) => [`${source.type}/${source.id}`, source]));

  return [...byKey.values()];
}
