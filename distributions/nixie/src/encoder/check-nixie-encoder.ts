import { startONNXEncoder } from '@heynixie/encoder-onnx';

// A question and two notes that share no keyword with it; the encoder works when the question lands
// nearer the note it means.
const question = 'when is the heating engineer coming';
const meantNote = 'The boiler service is booked for the 14th';
const otherNote = 'The car insurance renews in March';

// Loads the pinned encoder in encoderDir, encodes a question and two notes, and checks the question
// lands nearer the note it means. Returns the exit code: 0 when it does, 1 when it doesn't or the
// encoder refused to load.
export async function checkNixieEncoder(
  encoderDir: string,
  print: (line: string) => void,
): Promise<number> {
  const started = await startONNXEncoder(encoderDir)
    .then((encoder) => ({ kind: 'started', encoder }) as const)
    .catch((error: unknown) => ({ kind: 'refused', error: String(error) }) as const);

  if (started.kind === 'refused') {
    print(`refused encoder: ${started.error}`);

    return 1;
  }

  const encoder = started.encoder;

  try {
    const [query] = await encoder.encode([question], 'query');
    const [meant, other] = await encoder.encode([meantNote, otherNote], 'document');

    if (query === undefined || meant === undefined || other === undefined) {
      print('refused encoder: it returned fewer vectors than texts');

      return 1;
    }

    if (buildDot(query, meant) <= buildDot(query, other)) {
      print(`refused encoder: the question landed nearer "${otherNote}" than "${meantNote}"`);

      return 1;
    }

    print(
      `the encoder in ${encoderDir} encoded a query as ${String(query.length)} numbers and matched it by meaning`,
    );

    return 0;
  } finally {
    await encoder.close();
  }
}

// The vectors are unit length, so their dot product is their cosine.
function buildDot(left: Float32Array, right: Float32Array): number {
  return left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
}
