import { expect, test } from 'bun:test';
import { digestDeliveryKey } from './digest-delivery-key.ts';

test('it returns the SHA-256 of the key as UTF-16LE code units, in hex', () => {
  expect(digestDeliveryKey('abc')).toBe(
    new Bun.CryptoHasher('sha256')
      .update(new Uint8Array([0x61, 0, 0x62, 0, 0x63, 0]))
      .digest('hex'),
  );
});

test('it returns different digests for keys that differ only in a lone surrogate', () => {
  expect(digestDeliveryKey('\uD800')).not.toBe(digestDeliveryKey('\uD801'));
});
