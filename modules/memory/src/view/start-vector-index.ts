import { ignoreRejection } from '@zgeoff/std';
import type { IndexEntry } from '../memory/start-memory-index';
import type { Encoder, SearchFallback } from '../types';

export interface VectorMatch {
  readonly itemID: string;
  readonly similarity: number;
}

interface VectorMatchOptions {
  readonly limit: number;

  readonly minSimilarity: number;

  readonly excludedIDs?: readonly string[];
}

export type VectorRead =
  | { readonly kind: 'matches'; readonly matches: readonly VectorMatch[] }
  | { readonly kind: 'fallback'; readonly fallback: SearchFallback };

export interface VectorIndex {
  readonly rebuild: (entries: readonly IndexEntry[]) => Promise<boolean>;

  readonly update: (entry: IndexEntry) => void;

  readonly remove: (itemID: string) => void;

  readonly readMatches: (
    query: string,
    options: VectorMatchOptions,
  ) => Promise<readonly VectorMatch[] | null>;

  // Reads as readMatches does, except that an encoder that fails on the query reports its error and
  // answers a fallback in place of a rejection, so the search can run on keywords.
  readonly readMatchesOrFallback: (
    query: string,
    options: VectorMatchOptions,
  ) => Promise<VectorRead>;

  readonly isReady: () => boolean;

  readonly waitForIdle: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

interface VectorState {
  readonly encoder: Encoder;
  readonly onError: (error: unknown) => void;
  readonly vectors: Map<string, readonly Int8Array[]>;
  readonly generations: Map<string, number>;
  nextGeneration: number;
  isReady: boolean;
  isStopped: boolean;
  tail: Promise<boolean>;
}

// The index lives only in process memory, so a forgotten item's vector never outlives the process.
export function startVectorIndex(encoder: Encoder, onError: (error: unknown) => void): VectorIndex {
  const state: VectorState = {
    encoder,
    onError,
    vectors: new Map(),
    generations: new Map(),
    nextGeneration: 1,
    isReady: false,
    isStopped: false,
    tail: Promise.resolve(true),
  };

  return {
    rebuild: (entries) => runRebuild(state, entries),
    update: (entry) => {
      const generation = updateGeneration(state, entry.itemID);

      ignoreRejection(
        runQueuedEncoding(state, () => updateVectors(state, [{ ...entry, generation }])),
        'onError gets the failure, and stop waits for the queue',
      );
    },
    remove: (itemID) => {
      updateGeneration(state, itemID);
    },
    readMatches: async (query, options) => {
      const read = await readVectorMatches(state, query, options, 'reject');

      return read.kind === 'matches' ? read.matches : null;
    },
    readMatchesOrFallback: (query, options) =>
      readVectorMatches(state, query, options, 'fall-back'),
    isReady: () => state.isReady,
    waitForIdle: async () => {
      await state.tail;
    },
    stop: async () => {
      state.isStopped = true;
      state.isReady = false;

      await state.tail;

      state.vectors.clear();
    },
  };
}

const batchSize = 32;

async function runRebuild(state: VectorState, entries: readonly IndexEntry[]): Promise<boolean> {
  state.isReady = false;

  state.vectors.clear();

  const stamped = entries.map((entry) => ({
    ...entry,
    generation: updateGeneration(state, entry.itemID),
  }));

  const batches = Array.from({ length: Math.ceil(stamped.length / batchSize) }, (_, index) =>
    stamped.slice(index * batchSize, (index + 1) * batchSize),
  );

  const results = await Promise.all(
    batches.map((batch) => runQueuedEncoding(state, () => updateVectors(state, batch))),
  );

  state.isReady = !state.isStopped && results.every(Boolean);

  return state.isReady;
}

function updateGeneration(state: VectorState, itemID: string): number {
  const generation = state.nextGeneration;

  state.nextGeneration += 1;

  state.generations.set(itemID, generation);
  state.vectors.delete(itemID);

  return generation;
}

function runQueuedEncoding(state: VectorState, task: () => Promise<void>): Promise<boolean> {
  const run = runAfter(state, state.tail, task);

  state.tail = run;

  return run;
}

async function runAfter(
  state: VectorState,
  previous: Promise<boolean>,
  task: () => Promise<void>,
): Promise<boolean> {
  await previous;

  if (state.isStopped) {
    return false;
  }

  try {
    await task();

    return true;
  } catch (error) {
    state.onError(error);

    return false;
  }
}

interface StampedEntry extends IndexEntry {
  readonly generation: number;
}

async function updateVectors(state: VectorState, entries: readonly StampedEntry[]): Promise<void> {
  const current = entries.filter((entry) => isCurrent(state, entry));

  if (current.length === 0) {
    return;
  }

  const chunked = current.map((entry) => ({ entry, chunks: splitEntryText(state, entry.text) }));

  const encoded = await state.encoder.encode(
    chunked.flatMap((item) => item.chunks),
    'document',
  );

  let offset = 0;

  for (const item of chunked) {
    const vectors = encoded.slice(offset, offset + item.chunks.length);

    offset += item.chunks.length;

    if (vectors.length > 0 && isCurrent(state, item.entry)) {
      state.vectors.set(
        item.entry.itemID,
        vectors.map((vector) => toStoredVector(vector)),
      );
    }
  }
}

function isCurrent(state: VectorState, entry: StampedEntry): boolean {
  return state.generations.get(entry.itemID) === entry.generation;
}

function splitEntryText(state: VectorState, text: string): readonly string[] {
  const chunks = state.encoder.splitText?.(text) ?? [];

  return chunks.length === 0 ? [text] : chunks;
}

// The encoder's model is trained so that its first numbers carry most of a vector's meaning.
const storedWidth = 256;
const storedRange = 0.3;
const int8Max = 127;

function toStoredVector(vector: Float32Array): Int8Array {
  const cut = vector.slice(0, storedWidth);
  const norm = Math.hypot(...cut) || 1;

  return Int8Array.from(cut, (value) =>
    Math.round(Math.max(-1, Math.min(1, value / norm / storedRange)) * int8Max),
  );
}

type OnEncoderError = 'reject' | 'fall-back';

async function readVectorMatches(
  state: VectorState,
  query: string,
  options: VectorMatchOptions,
  onEncoderError: OnEncoderError,
): Promise<VectorRead> {
  if (!state.isReady) {
    return { kind: 'fallback', fallback: 'rebuilding' };
  }

  if (query.trim() === '') {
    return { kind: 'matches', matches: [] };
  }

  const encoded = await encodeQuery(state, query, onEncoderError);

  if (encoded === null) {
    return { kind: 'fallback', fallback: 'encoder-failed' };
  }

  if (encoded === undefined) {
    return { kind: 'matches', matches: [] };
  }

  return { kind: 'matches', matches: rankVectorMatches(state, toStoredVector(encoded), options) };
}

async function encodeQuery(
  state: VectorState,
  query: string,
  onEncoderError: OnEncoderError,
): Promise<Float32Array | undefined | null> {
  try {
    const [encoded] = await state.encoder.encode([query], 'query');

    return encoded;
  } catch (error) {
    if (onEncoderError === 'reject') {
      throw error;
    }

    state.onError(error);

    return null;
  }
}

function rankVectorMatches(
  state: VectorState,
  target: Int8Array,
  options: VectorMatchOptions,
): readonly VectorMatch[] {
  const excluded = new Set(options.excludedIDs);

  return [...state.vectors]
    .filter(([itemID]) => !excluded.has(itemID))
    .map(([itemID, vectors]) => ({
      itemID,
      similarity: Math.max(...vectors.map((vector) => buildSimilarity(target, vector))),
    }))
    .filter((match) => match.similarity >= options.minSimilarity)
    .toSorted((first, second) => second.similarity - first.similarity)
    .slice(0, options.limit);
}

function buildSimilarity(first: Int8Array, second: Int8Array): number {
  let sum = 0;

  for (const [index, value] of first.entries()) {
    sum += value * (second[index] ?? 0);
  }

  return sum * (storedRange / int8Max) ** 2;
}
