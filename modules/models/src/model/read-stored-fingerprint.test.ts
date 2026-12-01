import { expect, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { buildMockModelProfile } from '../test-utils/build-mock-model-profile';
import { readStoredFingerprint } from './read-stored-fingerprint';

async function setupTest() {
  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key-1234' },
  });

  return { credentials, profile: buildMockModelProfile({ id: 'opus' }) };
}

test('#readStoredFingerprint reads null for a stored name that holds no key yet', async () => {
  const ctx = await setupTest();

  const fingerprint = await readStoredFingerprint(ctx.credentials.store, {
    profile: ctx.profile,
    credential: { backend: 'stored', name: 'work-key' },
  });

  expect(fingerprint).toBeNull();
});

test('#readStoredFingerprint reads a new fingerprint once the key is replaced', async () => {
  const ctx = await setupTest();

  const resolved = {
    profile: ctx.profile,
    credential: { backend: 'stored', name: 'work-key' },
  } as const;

  const first = await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');
  const readFirst = await readStoredFingerprint(ctx.credentials.store, resolved);

  expect(readFirst).toBe(first);

  const second = await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-2');
  const readSecond = await readStoredFingerprint(ctx.credentials.store, resolved);

  expect(readSecond).toBe(second);
});

test('#readStoredFingerprint reads null for a profile that names no stored key', async () => {
  const ctx = await setupTest();

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const fingerprint = await readStoredFingerprint(ctx.credentials.store, {
    profile: ctx.profile,
    credential: null,
  });

  expect(fingerprint).toBeNull();
});
