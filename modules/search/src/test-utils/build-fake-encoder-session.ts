import type { EncodeKind, EncoderSession } from '../types.ts';

export interface FakeEncoderOptions {
  // Words that share a meaning share a number, so they encode alike.
  readonly meanings: Readonly<Record<string, number>>;

  // Every text holding this word fails to encode.
  readonly failingWord?: string;
}

export interface FakeEncoderSession extends EncoderSession {
  readonly encoded: readonly { readonly text: string; readonly kind: EncodeKind }[];
  readonly isClosed: () => boolean;
}

// Encodes a text as the meanings of its words, so a test chooses which texts are close. A word with no
// meaning listed counts for nothing.
export function buildFakeEncoderSession(options: FakeEncoderOptions): FakeEncoderSession {
  const encoded: { text: string; kind: EncodeKind }[] = [];
  let isClosed = false;

  return {
    encoded,
    isClosed: () => isClosed,
    encode: (texts, kind) =>
      Promise.try(() => {
        const vectors = texts.map((text) => buildFakeVector(text, options));

        encoded.push(...texts.map((text) => ({ text, kind })));

        return vectors;
      }),
    close: () => {
      isClosed = true;

      return Promise.resolve();
    },
  };
}

// Stored vectors keep 256 numbers over a narrow range, so a meaning spreads over 16 of them: a text of
// one meaning then normalises to 0.25 on each, inside that range. Meanings run from 0 to 15.
const MEANING_WIDTH = 16;

function buildFakeVector(text: string, options: FakeEncoderOptions): Float32Array {
  const words = text.toLowerCase().split(/\W+/u);

  if (options.failingWord !== undefined && words.includes(options.failingWord)) {
    throw new Error('the fake encoder could not read this text');
  }

  const vector = new Float32Array(384);

  for (const word of words) {
    const meaning = options.meanings[word];

    if (meaning !== undefined) {
      vector.fill(1, meaning * MEANING_WIDTH, (meaning + 1) * MEANING_WIDTH);
    }
  }

  return vector;
}
