import { STORED_MAX, STORED_RANGE, STORED_WIDTH } from '../constants.ts';

export interface VectorMatch {
  readonly key: string;
  readonly similarity: number;
}

export interface VectorQuery {
  readonly limit: number;
  readonly minSimilarity: number;
  readonly excludedKeys?: readonly string[];
}

// Each entry keeps one vector per chunk of its text, in process memory only, so a forgotten entry's
// vectors never reach disk and are gone once removed. Each vector is the stored form that
// toStoredVector gives.
export interface VectorIndex {
  readonly set: (key: string, vectors: readonly Int8Array[]) => void;
  readonly remove: (key: string) => void;
  readonly keys: () => readonly string[];
  readonly readMatches: (query: Int8Array, options: VectorQuery) => readonly VectorMatch[];
}

export function createVectorIndex(): VectorIndex {
  const entries = new Map<string, readonly Int8Array[]>();

  return {
    set: (key, vectors) => {
      entries.set(key, vectors);
    },
    remove: (key) => {
      entries.delete(key);
    },
    keys: () => [...entries.keys()],
    readMatches: (query, options) => collectVectorMatches(entries, query, options),
  };
}

export function toStoredVector(vector: Float32Array): Int8Array {
  const cut = vector.slice(0, STORED_WIDTH);
  const norm = Math.hypot(...cut) || 1;

  return Int8Array.from(cut, (value) =>
    Math.round(Math.max(-1, Math.min(1, value / norm / STORED_RANGE)) * STORED_MAX),
  );
}

// An item scores by the best of its chunks.
function collectVectorMatches(
  entries: ReadonlyMap<string, readonly Int8Array[]>,
  query: Int8Array,
  options: VectorQuery,
): readonly VectorMatch[] {
  const excluded = new Set(options.excludedKeys);

  return [...entries]
    .filter(([key, vectors]) => !excluded.has(key) && vectors.length > 0)
    .map(([key, vectors]) => ({
      key,
      similarity: Math.max(...vectors.map((vector) => getSimilarity(query, vector))),
    }))
    .filter((match) => match.similarity >= options.minSimilarity)
    .toSorted(
      (first, second) =>
        second.similarity - first.similarity || first.key.localeCompare(second.key),
    )
    .slice(0, options.limit);
}

function getSimilarity(first: Int8Array, second: Int8Array): number {
  let sum = 0;

  for (const [index, value] of first.entries()) {
    sum += value * (second[index] ?? 0);
  }

  return sum * (STORED_RANGE / STORED_MAX) ** 2;
}
