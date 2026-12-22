import { expect, test } from 'bun:test';
import { buildHostHeldName, buildLegacyHostHeldName } from '@heynixie/credentials';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import type { SecretSpec } from '@heynixie/sandbox';
import { buildMockLoopProfile } from '../test-utils/build-mock-loop-profile';
import { bindHarness } from './bind-harness';
import { grantModelSecret } from './grant-model-secret';

async function setupTest() {
  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key-1234' },
  });

  const added: SecretSpec[] = [];

  const held = new Set<string>();

  const profile = buildMockLoopProfile({
    id: 'opus',
    baseURL: 'https://api.anthropic.com',
    api: 'openai-responses',
    credential: 'deployment:anthropic',
  });

  const request = {
    profileID: 'opus',
    credential: 'deployment:anthropic',
    heldBy: 'credential',
    header: 'bearer',
    host: 'api.anthropic.com',
  } as const;

  return {
    request,
    credentials,
    added,
    held,
    profile,
    harness: bindHarness(profile),
    sandboxes: {
      probeSecret: (name: string) => Promise.resolve(held.has(name)),

      // like the broker adapter: a secret with no value must already be held
      addSecret: (secret: SecretSpec) => {
        if (secret.value === null && !held.has(secret.name)) {
          return Promise.reject(new Error(`impd holds no secret ${secret.name}`));
        }

        added.push(secret);

        return Promise.resolve();
      },
    },
  };
}

test('it grants a credential the sandbox host holds under the name of its credential', async () => {
  const ctx = await setupTest();

  ctx.held.add(buildHostHeldName(ctx.request));

  const secret = await grantModelSecret({ profile: ctx.profile, credential: null }, ctx.harness, {
    store: ctx.credentials.store,
    sandboxes: ctx.sandboxes,
  });

  expect(secret).toStrictEqual({
    name: buildHostHeldName(ctx.request),
    host: 'api.anthropic.com',
    header: 'bearer',
  });

  expect(ctx.added).toMatchObject([{ value: null }]);
});

test('it grants the credential name when the sandbox host holds both names', async () => {
  const ctx = await setupTest();

  ctx.held.add(buildHostHeldName(ctx.request));
  ctx.held.add(buildLegacyHostHeldName(ctx.request));

  const secret = await grantModelSecret({ profile: ctx.profile, credential: null }, ctx.harness, {
    store: ctx.credentials.store,
    sandboxes: ctx.sandboxes,
  });

  expect(secret.name).toBe(buildHostHeldName(ctx.request));
});

test('it fails naming the credential name when the sandbox host holds neither name', async () => {
  const ctx = await setupTest();

  await expect(
    grantModelSecret({ profile: ctx.profile, credential: null }, ctx.harness, {
      store: ctx.credentials.store,
      sandboxes: ctx.sandboxes,
    }),
  ).rejects.toThrow(`impd holds no secret ${buildHostHeldName(ctx.request)}`);
});

test('it grants the profile name when the sandbox host holds only that name', async () => {
  const ctx = await setupTest();

  ctx.held.add(buildLegacyHostHeldName(ctx.request));

  const secret = await grantModelSecret({ profile: ctx.profile, credential: null }, ctx.harness, {
    store: ctx.credentials.store,
    sandboxes: ctx.sandboxes,
  });

  expect(secret.name).toBe(buildLegacyHostHeldName(ctx.request));
});

test('it grants a plan profile under the name of its profile, since its secret is the route key', async () => {
  const ctx = await setupTest();

  ctx.held.add(
    buildLegacyHostHeldName({
      profileID: 'plan',
      credential: 'deployment:plan',
      heldBy: 'profile',
      header: 'bearer',
      host: 'chatgpt.com',
    }),
  );

  const profile = buildMockLoopProfile({
    id: 'plan',
    baseURL: 'https://chatgpt.com',
    api: 'openai-responses',
    credential: 'deployment:plan',
    planLogin: true,
  });

  const secret = await grantModelSecret({ profile, credential: null }, bindHarness(profile), {
    store: ctx.credentials.store,
    sandboxes: ctx.sandboxes,
  });

  expect(secret.name).toBe(
    buildLegacyHostHeldName({
      profileID: 'plan',
      credential: 'deployment:plan',
      heldBy: 'profile',
      header: 'bearer',
      host: 'chatgpt.com',
    }),
  );
});

test('it gives two profiles on one credential, header and host one secret name', async () => {
  const ctx = await setupTest();

  ctx.held.add(buildHostHeldName(ctx.request));

  const other = buildMockLoopProfile({
    id: 'sonnet',
    baseURL: 'https://api.anthropic.com',
    api: 'openai-responses',
    credential: ctx.profile.credential,
  });

  const options = { store: ctx.credentials.store, sandboxes: ctx.sandboxes };

  const first = await grantModelSecret(
    { profile: ctx.profile, credential: null },
    ctx.harness,
    options,
  );

  const second = await grantModelSecret(
    { profile: other, credential: null },
    bindHarness(other),
    options,
  );

  expect(second.name).toBe(first.name);
});

test('it grants a credential nixie holds with its reference and keyed fingerprint', async () => {
  const ctx = await setupTest();

  const secret = await grantModelSecret(
    { profile: ctx.profile, credential: buildMockCredentialRef('anthropic') },
    ctx.harness,
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  expect(secret).toStrictEqual({
    name: expect.stringMatching(/^nixie-model-[0-9a-f]{19}$/u),
    host: 'api.anthropic.com',
    header: 'bearer',
    reference: 'deployment:anthropic',
    fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
  });
});

test('it hands the value to the sandbox adapter alone, never to the caller', async () => {
  const ctx = await setupTest();

  const secret = await grantModelSecret(
    { profile: ctx.profile, credential: buildMockCredentialRef('anthropic') },
    ctx.harness,
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  expect(JSON.stringify(secret)).not.toContain('not-a-real-key-1234');
  expect(ctx.added).toMatchObject([{ value: 'not-a-real-key-1234' }]);
});

test('it refuses a stored credential that holds no key, and grants nothing to the sandbox', async () => {
  const ctx = await setupTest();

  const granting = grantModelSecret(
    { profile: ctx.profile, credential: { backend: 'stored', name: 'work-key' } },
    ctx.harness,
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  await expect(granting).rejects.toThrow(/holds no key yet/u);

  expect(ctx.added).toStrictEqual([]);
});

test('it grants a key stored after the start, with its stored reference', async () => {
  const ctx = await setupTest();

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const secret = await grantModelSecret(
    { profile: ctx.profile, credential: { backend: 'stored', name: 'work-key' } },
    ctx.harness,
    { store: ctx.credentials.store, sandboxes: ctx.sandboxes },
  );

  expect({ secret, added: ctx.added.map((spec) => spec.value) }).toStrictEqual({
    secret: {
      name: expect.stringMatching(/^nixie-model-[0-9a-f]{19}$/u),
      host: 'api.anthropic.com',
      header: 'bearer',
      reference: 'stored:work-key',
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
    added: ['not-a-stored-key-1'],
  });
});

test('it grants a replaced key under a new name, so a later step runs on the new value', async () => {
  const ctx = await setupTest();

  const credential = { backend: 'stored', name: 'work-key' } as const;
  const options = { store: ctx.credentials.store, sandboxes: ctx.sandboxes };

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const first = await grantModelSecret({ profile: ctx.profile, credential }, ctx.harness, options);

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-2');

  const second = await grantModelSecret({ profile: ctx.profile, credential }, ctx.harness, options);

  expect({
    isRenamed: first.name !== second.name,
    added: ctx.added.map((spec) => spec.value),
  }).toStrictEqual({ isRenamed: true, added: ['not-a-stored-key-1', 'not-a-stored-key-2'] });
});

test('it adds a stored key to the own values, so a scan cuts it from a result', async () => {
  const ctx = await setupTest();

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  expect(ctx.credentials.ownValues.read({ minChars: 1 })).toContain('not-a-stored-key-1');
});
