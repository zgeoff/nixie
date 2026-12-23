import { toSettledResult } from '@zgeoff/std';
import { startONNXEncoder } from './start-onnx-encoder.ts';

export type EncoderCheck =
  | { readonly kind: 'works'; readonly width: number }
  | { readonly kind: 'refused'; readonly detail: string };

// A question and two notes that share no keyword with it; the encoder works when the question lands
// nearer the note it means.
const question = 'when is the heating engineer coming';
const meantNote = 'The boiler service is booked for the 14th';
const otherNote = 'The car insurance renews in March';

// Loads the pinned model in modelDir, encodes a question and two notes, and checks that the question
// lands nearer the note it means. A folder that the encoder refuses to load is refused here too.
export async function checkONNXEncoder(modelDir: string): Promise<EncoderCheck> {
  const started = await toSettledResult(startONNXEncoder(modelDir));

  if (started.status === 'rejected') {
    return { kind: 'refused', detail: String(started.reason) };
  }

  const encoder = started.value;

  try {
    const [query] = await encoder.encode([question], 'query');
    const [meant, other] = await encoder.encode([meantNote, otherNote], 'document');

    if (query === undefined || meant === undefined || other === undefined) {
      return { kind: 'refused', detail: 'it returned fewer vectors than texts' };
    }

    return buildDot(query, meant) <= buildDot(query, other)
      ? {
          kind: 'refused',
          detail: `the question landed nearer "${otherNote}" than "${meantNote}"`,
        }
      : { kind: 'works', width: query.length };
  } finally {
    await encoder.close();
  }
}

// The vectors are unit length, so their dot product is their cosine.
function buildDot(left: Float32Array, right: Float32Array): number {
  return left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
}
