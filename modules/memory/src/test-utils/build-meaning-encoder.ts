import type { EncodeKind, Encoder } from '@heynixie/search';

export interface MeaningEncoder {
  readonly encoder: Encoder;

  // each text the encoder read, in order, with what it read it as
  readonly encoded: readonly { readonly text: string; readonly kind: EncodeKind }[];
  readonly readOpens: () => number;
}

// An encoder that reads a text as the meanings of its words, so a test chooses which texts are
// close. Words that share a number share a meaning; a word with no number counts for nothing.
export function buildMeaningEncoder(meanings: Readonly<Record<string, number>>): MeaningEncoder {
  const encoded: { text: string; kind: EncodeKind }[] = [];
  const opens = { count: 0 };

  return {
    encoded,
    readOpens: () => opens.count,
    encoder: {
      id: 'meaning-encoder-1',
      open: () => {
        opens.count += 1;

        return Promise.resolve({
          encode: (texts, kind) => {
            encoded.push(...texts.map((text) => ({ text, kind })));

            return Promise.resolve(texts.map((text) => buildVector(text, meanings)));
          },
          close: () => Promise.resolve(),
        });
      },
    },
  };
}

// Stored vectors keep 256 numbers over a narrow range, so a meaning spreads over 16 of them.
const MEANING_WIDTH = 16;

function buildVector(text: string, meanings: Readonly<Record<string, number>>): Float32Array {
  const vector = new Float32Array(384);

  for (const word of text.toLowerCase().split(/\W+/u)) {
    const meaning = meanings[word];

    if (meaning !== undefined) {
      vector.fill(1, meaning * MEANING_WIDTH, (meaning + 1) * MEANING_WIDTH);
    }
  }

  return vector;
}
