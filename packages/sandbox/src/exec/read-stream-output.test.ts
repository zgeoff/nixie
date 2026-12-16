import { expect, test } from 'bun:test';
import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import { readStreamOutput } from './read-stream-output.ts';

test('it cuts output past 1 MiB and counts every byte', async () => {
  const chunk = new Uint8Array(700 * 1024).fill(7);

  const collected = await readStreamOutput(
    new Blob([chunk, chunk, chunk]).stream(),
    EXEC_OUTPUT_LIMIT_BYTES,
  );

  expect({
    limit: EXEC_OUTPUT_LIMIT_BYTES,
    kept: collected.bytes.byteLength,
    total: collected.totalBytes,
    isCut: collected.isCut,
  }).toStrictEqual({ limit: 1_048_576, kept: 1_048_576, total: 3 * 700 * 1024, isCut: true });
});

test('it keeps output under the limit whole', async () => {
  const collected = await readStreamOutput(
    new Blob(['he', 'llo']).stream(),
    EXEC_OUTPUT_LIMIT_BYTES,
  );

  expect(collected).toStrictEqual({
    bytes: new TextEncoder().encode('hello'),
    totalBytes: 5,
    isCut: false,
  });
});
