import { expect, test } from 'bun:test';
import { deriveWrappingKey } from './derive-wrapping-key';

test('it throws on a one-byte PRF output', async () => {
  const output = new Uint8Array([7]).toBase64({ alphabet: 'base64url' });

  await expect(deriveWrappingKey(output, 'salt', 'entry-1')).rejects.toThrow(/needs at least 32/u);
});

test('it throws on an output that is not base64url', async () => {
  await expect(deriveWrappingKey('not base64!', 'salt', 'entry-1')).rejects.toThrow();
});

test('it derives a key from a 32-byte output', async () => {
  const output = crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: 'base64url' });

  const key = await deriveWrappingKey(output, 'salt', 'entry-1');

  expect(key.algorithm).toStrictEqual({ name: 'AES-GCM', length: 256 });
});
