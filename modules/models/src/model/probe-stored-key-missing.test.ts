import { expect, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { buildMockModelProfile } from '../test-utils/build-mock-model-profile';
import { probeStoredKeyMissing } from './probe-stored-key-missing';

async function setupTest() {
  const credentials = await createTestCredentials({});

  const profile = buildMockModelProfile({ id: 'opus' });

  return {
    credentials,
    stored: { profile, credential: { backend: 'stored', name: 'work-key' } } as const,
    unstored: { profile, credential: null },
  };
}

test('#probeStoredKeyMissing is true for a stored name that holds no key yet', async () => {
  const ctx = await setupTest();
  const isMissing = await probeStoredKeyMissing(ctx.credentials.store, ctx.stored);

  expect(isMissing).toBe(true);
});

test('#probeStoredKeyMissing is false once the key is stored', async () => {
  const ctx = await setupTest();

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const isMissing = await probeStoredKeyMissing(ctx.credentials.store, ctx.stored);

  expect(isMissing).toBe(false);
});

test('#probeStoredKeyMissing is false for a profile that names no stored key', async () => {
  const ctx = await setupTest();
  const isMissing = await probeStoredKeyMissing(ctx.credentials.store, ctx.unstored);

  expect(isMissing).toBe(false);
});
