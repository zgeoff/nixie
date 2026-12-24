import { expect, test } from 'bun:test';
import { deriveWrapKey } from './derive-wrap-key.ts';

test('it derives an AES-GCM key that nothing can export', async () => {
  const key = await deriveWrapKey(new Uint8Array(32).fill(7), 'c2FsdC1vZi10aGUtdmF1bHQ', 'copy');

  expect({ algorithm: key.algorithm.name, extractable: key.extractable }).toStrictEqual({
    algorithm: 'AES-GCM',
    extractable: false,
  });
});

test('it derives a key that opens what a key from another salt sealed never', async () => {
  const iv = new Uint8Array(12);

  const first = await deriveWrapKey(new Uint8Array(32).fill(7), 'c2FsdC1vZi10aGUtdmF1bHQ', 'copy');
  const second = await deriveWrapKey(new Uint8Array(32).fill(7), 'YW5vdGhlci1zYWx0', 'copy');
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, first, new Uint8Array(8));

  await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, second, sealed)).rejects.toThrow();
});
