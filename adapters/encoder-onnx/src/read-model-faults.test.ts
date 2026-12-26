import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readModelFaults } from './read-model-faults.ts';

async function setupTest() {
  const modelDir = await mkdtemp(join(tmpdir(), 'encoder-model-'));

  onTestFinished(() => rm(modelDir, { recursive: true, force: true }));

  await writeFile(join(modelDir, 'tokenizer.json'), '{}');

  // the SHA-256 of the two bytes {}
  const emptyObjectSHA = '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a';

  return { modelDir, emptyObjectSHA };
}

test('it finds no fault when each pinned file is present with its SHA-256', async () => {
  const ctx = await setupTest();

  const faults = await readModelFaults(ctx.modelDir, [
    { name: 'tokenizer.json', sha256: ctx.emptyObjectSHA },
  ]);

  expect(faults).toStrictEqual([]);
});

test('it names a missing file and a file whose SHA-256 differs', async () => {
  const ctx = await setupTest();

  const faults = await readModelFaults(ctx.modelDir, [
    { name: 'tokenizer.json', sha256: '0'.repeat(64) },
    { name: 'onnx/model_quantized.onnx', sha256: '0'.repeat(64) },
  ]);

  expect(faults).toStrictEqual([
    `tokenizer.json has SHA-256 ${ctx.emptyObjectSHA}, not ${'0'.repeat(64)}`,
    'onnx/model_quantized.onnx is missing',
  ]);
});
