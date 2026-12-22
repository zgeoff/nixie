import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ONNX_ENCODER_ID } from '@heynixie/encoder-onnx';
import { pickNixieEncoder } from './pick-nixie-encoder.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-encoder-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder };
}

test('it picks no encoder when no model folder is set', () => {
  expect(pickNixieEncoder(null)).toBeNull();
});

test('it names the pinned model without opening the folder', () => {
  const ctx = setupTest();

  expect(pickNixieEncoder(ctx.folder)?.id).toBe(ONNX_ENCODER_ID);
});

test('it refuses to open a folder that holds no model, naming the missing file', async () => {
  const ctx = setupTest();
  const encoder = pickNixieEncoder(ctx.folder);

  await expect(encoder?.open(new AbortController().signal)).rejects.toThrow(
    'onnx/model_quantized.onnx is missing',
  );
});
