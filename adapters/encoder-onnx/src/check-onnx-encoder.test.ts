import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { checkONNXEncoder } from './check-onnx-encoder.ts';

// The model files never download in a test, so a test that needs them runs only where this names a
// folder that holds them.
const modelDir = process.env['NIXIE_ENCODER_DIR'] ?? '';

test('it refuses a folder that holds no model, and says which folder', async () => {
  const folder = createTempDir('encoder-check').path;

  const checked = await checkONNXEncoder(folder);

  expect(checked).toStrictEqual({
    kind: 'refused',
    detail: expect.stringContaining(`the encoder model in ${folder} is not the pinned one`),
  });
});

test.skipIf(modelDir === '')(
  'it matches a question to the note it means, with the real encoder',
  async () => {
    const checked = await checkONNXEncoder(process.env['NIXIE_ENCODER_DIR'] ?? '');

    expect(checked).toStrictEqual({ kind: 'works', width: 768 });
  },
);
