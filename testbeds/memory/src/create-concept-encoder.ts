import type { Encoder } from '@heynixie/memory';

export interface ConceptEncoder extends Encoder {
  // every text encode got, with its kind, in order
  readonly calls: { readonly text: string; readonly kind: string }[];

  // makes each later call reject with this message, or work again with null
  readonly failWith: (message: string | null) => void;
}

const BLOCK_WIDTH = 16;

// A stand-in for a model: each word listed under a concept adds to that concept's block of 16
// dimensions, spread as a real model's meaning is, so texts that share a concept but no word come
// out similar. A word's case and a trailing s do not matter.

export function createConceptEncoder(
  concepts: Readonly<Record<string, readonly string[]>>,
): ConceptEncoder {
  const axisOf = new Map<string, number>();

  for (const [index, words] of Object.values(concepts).entries()) {
    for (const word of words) {
      axisOf.set(word, index);
    }
  }

  const calls: { text: string; kind: string }[] = [];
  let failure: string | null = null;

  return {
    calls,
    failWith: (message) => {
      failure = message;
    },
    encode: (texts, kind) => {
      if (failure !== null) {
        return Promise.reject(new Error(failure));
      }

      return Promise.resolve(
        texts.map((text) => {
          calls.push({ text, kind });

          const vector = new Float32Array(384);

          for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
            const axis = axisOf.get(word) ?? axisOf.get(word.replace(/s$/u, ''));

            if (axis !== undefined) {
              const start = axis * BLOCK_WIDTH;

              vector.set(
                vector.subarray(start, start + BLOCK_WIDTH).map((value) => value + 1),
                start,
              );
            }
          }

          return vector;
        }),
      );
    },
  };
}
