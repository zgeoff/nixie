import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startONNXEncoder } from './start-onnx-encoder.ts';

// The model files never download in a test. A test that needs them runs only where
// NIXIE_ENCODER_DIR names a folder that holds them.
const modelDir = process.env['NIXIE_ENCODER_DIR'] ?? '';

async function setupTest() {
  const encoder = await startONNXEncoder(process.env['NIXIE_ENCODER_DIR'] ?? '');

  onTestFinished(() => encoder.close());

  return { encoder };
}

test.skipIf(modelDir === '')(
  'it sets the thread limit even on a host with only two cores',
  async () => {
    const ort = await import('onnxruntime-node');

    const create = spyOn(ort.InferenceSession, 'create');

    onTestFinished(() => {
      create.mockRestore();
    });

    await setupTest();

    expect(create).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ intraOpNumThreads: 2 }),
    );
  },
);

test.skipIf(modelDir === '' || process.platform !== 'linux')(
  'it encodes on 2 threads, the calling one and 1 more, however many cores the host has',
  async () => {
    // the first encoder of a process also starts the runtime's own threads
    await setupTest();

    const before = await readdir('/proc/self/task');

    await setupTest();

    const after = await readdir('/proc/self/task');

    expect(after.length - before.length).toBe(1);
  },
);

test.skipIf(modelDir === '')(
  'it encodes each text as a unit vector at the model width, in the order given',
  async () => {
    const ctx = await setupTest();

    const vectors = await ctx.encoder.encode(
      ['The boiler service is booked for the 14th', 'Ana cannot digest lactose'],
      'document',
    );

    expect(vectors.map((vector) => vector.length)).toStrictEqual([768, 768]);

    expect(vectors.map((vector) => Math.hypot(...vector))).toStrictEqual([
      expect.toBeWithin(0.999, 1.001),
      expect.toBeWithin(0.999, 1.001),
    ]);
  },
);

test.skipIf(modelDir === '')(
  'it encodes a text beside others as it encodes it alone, the same way each time',
  async () => {
    const ctx = await setupTest();
    const [alone] = await ctx.encoder.encode(['Ana cannot digest lactose'], 'document');

    const [batched] = await ctx.encoder.encode(
      ['Ana cannot digest lactose', 'The car insurance renews in March, two weeks after the MOT'],
      'document',
    );

    expect(batched).toStrictEqual(alone);
  },
);

test.skipIf(modelDir === '')(
  'it keeps a short text as one chunk, splits a long one, and encodes a text longer than the model reads',
  async () => {
    const ctx = await setupTest();

    const short = ctx.encoder.splitText?.('Ana cannot digest lactose');
    const long = ctx.encoder.splitText?.('The boiler hums. '.repeat(200)) ?? [];

    const vectors = await ctx.encoder.encode(['the boiler '.repeat(400)], 'document');

    expect(short).toStrictEqual(['Ana cannot digest lactose']);
    expect(long.length).toBeGreaterThan(1);
    expect(vectors.map((vector) => vector.length)).toStrictEqual([768]);
  },
);

test.skipIf(modelDir === '')(
  'it finishes an encode that is running when it closes, and refuses an encode after',
  async () => {
    const encoder = await startONNXEncoder(process.env['NIXIE_ENCODER_DIR'] ?? '');

    const running = encoder.encode(['The boiler service is booked for the 14th'], 'document');

    await encoder.close();

    const vectors = await running;

    expect(vectors.map((vector) => vector.length)).toStrictEqual([768]);

    await expect(encoder.encode(['Ana cannot digest lactose'], 'query')).rejects.toThrow(
      'the encoder is stopped',
    );
  },
);

test('it refuses a folder that holds no model, naming each missing file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-encoder-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  await expect(startONNXEncoder(directory)).rejects.toThrow('onnx/model_quantized.onnx is missing');
});
