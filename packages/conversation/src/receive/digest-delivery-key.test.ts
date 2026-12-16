import { expect, test } from 'bun:test';
import { digestDeliveryKey } from './digest-delivery-key.ts';

test('it returns the SHA-256 of the key in hex, which holds none of the key', () => {
  expect(digestDeliveryKey('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});
