import { expect, test } from 'bun:test';
import { buildJSONDigest } from './build-json-digest.ts';

function setupTest() {
  const seen: string[] = [];

  return {
    seen,
    digest: (label: string, value: Parameters<typeof buildJSONDigest>[1]) =>
      buildJSONDigest(label, value, (purpose, bytes) => {
        seen.push(`${purpose}:${new TextDecoder().decode(bytes)}`);

        return Uint8Array.from([0, 15, 255]);
      }),
  };
}

test('it keys the digest by purpose and hex-encodes it', () => {
  const ctx = setupTest();

  expect(ctx.digest('garden.water', { bed: 'b1' })).toBe('000fff');
});

test('it digests the same value in any key order alike', () => {
  const ctx = setupTest();

  ctx.digest('garden.water', { bed: 'b1', litres: 2, depth: { cm: 3, at: 'root' } });
  ctx.digest('garden.water', { depth: { at: 'root', cm: 3 }, litres: 2, bed: 'b1' });

  expect(ctx.seen).toStrictEqual([
    'kernel.input:["garden.water",{"bed":"b1","depth":{"at":"root","cm":3},"litres":2}]',
    'kernel.input:["garden.water",{"bed":"b1","depth":{"at":"root","cm":3},"litres":2}]',
  ]);
});
