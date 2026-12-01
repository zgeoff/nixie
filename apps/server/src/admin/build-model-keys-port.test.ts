import { expect, test } from 'bun:test';
import { buildHostHeldName } from '@heynixie/credentials';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import { buildMockModelProfile } from '@heynixie/models/test-utils';
import type { SecretSpec } from '@heynixie/sandbox';
import { buildModelKeysPort } from './build-model-keys-port';

async function setupTest() {
  const credentials = await createTestCredentials({});

  const chat = buildMockModelProfile({ id: 'chat', credential: 'stored:work-key' });
  const worker = buildMockModelProfile({ id: 'worker', credential: 'stored:work-key' });
  const other = buildMockModelProfile({ id: 'other', credential: 'deployment:anthropic' });

  const port = buildModelKeysPort({
    models: { profiles: { chat, worker, other } },
    store: credentials.store,
  });

  const added: SecretSpec[] = [];

  return {
    credentials,
    port,
    chat,
    added,
    sandboxes: { addSecret: (secret: SecretSpec) => Promise.resolve(void added.push(secret)) },
  };
}

test('#readSlots lists each stored name with the profiles that hold it, and no key yet', async () => {
  const ctx = await setupTest();
  const slots = await ctx.port.readSlots();

  expect(slots).toStrictEqual([
    { name: 'work-key', profiles: ['chat', 'worker'], fingerprint: null, updatedAtMs: null },
  ]);
});

test('#write refuses a name that no profile holds, and stores nothing', async () => {
  const ctx = await setupTest();
  const written = await ctx.port.write('other-key', 'not-a-real-key-1');

  expect({ written, info: await ctx.credentials.store.readStoredInfo() }).toStrictEqual({
    written: null,
    info: [],
  });
});

test('#write stores a key that a profile then runs a step on', async () => {
  const ctx = await setupTest();
  const written = await ctx.port.write('work-key', 'not-a-real-key-1');

  const secret = await grantModelSecret(
    { profile: ctx.chat, credential: { backend: 'stored', name: 'work-key' } },
    bindHarness(ctx.chat),
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  expect({ granted: ctx.added.map((spec) => spec.value), secret }).toStrictEqual({
    granted: ['not-a-real-key-1'],
    secret: expect.objectContaining({
      fingerprint: written?.fingerprint,
      reference: 'stored:work-key',
    }),
  });
});

test('#write replaces the key, so the next grant carries the new value under a new name', async () => {
  const ctx = await setupTest();

  const credential = { backend: 'stored', name: 'work-key' } as const;
  const options = { store: ctx.credentials.store, sandboxes: ctx.sandboxes };

  await ctx.port.write('work-key', 'not-a-real-key-1');

  const first = await grantModelSecret(
    { profile: ctx.chat, credential },
    bindHarness(ctx.chat),
    options,
  );

  await ctx.port.write('work-key', 'not-a-real-key-2');

  const second = await grantModelSecret(
    { profile: ctx.chat, credential },
    bindHarness(ctx.chat),
    options,
  );

  expect({ isRenamed: first.name !== second.name, last: ctx.added.at(-1)?.value }).toStrictEqual({
    isRenamed: true,
    last: 'not-a-real-key-2',
  });
});

test('#readSlots shows the fingerprint of the stored key and never its value', async () => {
  const ctx = await setupTest();

  await ctx.port.write('work-key', 'not-a-real-key-1');

  const slots = await ctx.port.readSlots();

  expect(JSON.stringify(slots)).not.toContain('not-a-real-key-1');
  expect(slots[0]?.fingerprint).toMatch(/^[0-9a-f]{8}$/u);
});

test('it never grants a profile whose stored key is missing under the sandbox host name', async () => {
  const ctx = await setupTest();

  const granting = grantModelSecret(
    { profile: ctx.chat, credential: { backend: 'stored', name: 'work-key' } },
    bindHarness(ctx.chat),
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  await expect(granting).rejects.toThrow(/holds no key yet/u);

  expect(
    ctx.added.some(
      (spec) =>
        spec.name ===
        buildHostHeldName({
          profileID: 'chat',
          header: 'x-api-key',
          host: new URL(ctx.chat.baseURL).hostname,
        }),
    ),
  ).toBe(false);
});
