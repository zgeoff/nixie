import { expect, test } from 'bun:test';
import { hashConsentState } from './hash-consent-state';

test('#hashConsentState returns the SHA-256 of the state as lowercase hex', async () => {
  const hashed = await hashConsentState('abc');

  expect(hashed).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
