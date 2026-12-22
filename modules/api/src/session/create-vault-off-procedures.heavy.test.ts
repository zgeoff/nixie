import { expect, test } from 'bun:test';
import type { Assertion } from '../passkey/challenge-for';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

async function setupTest() {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  return { api, client: buildTestClient(api.url, owner.token, 'https://nixie.example.org') };
}

test('#list answers FEATURE_OFF when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const listed = ctx.client.vault.list();

  await Promise.allSettled([listed]);

  await expect(listed).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('#groups.add answers FEATURE_OFF when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const added = ctx.client.vault.groups.add({ name: 'household' });

  await Promise.allSettled([added]);

  await expect(added).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('#reveal answers FEATURE_OFF when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const revealed = ctx.client.vault.reveal({ account: 'a7q2m9x4kd' });

  await Promise.allSettled([revealed]);

  await expect(revealed).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('it answers FEATURE_OFF to a passkey challenge for a vault change while the vault is off', async () => {
  const ctx = await setupTest();

  const challenge = ctx.client.passkeys.challenge({
    for: { kind: 'vault_write', request: { op: 'forget', account: 'a7q2m9x4kd' } },
  });

  await Promise.allSettled([challenge]);

  await expect(challenge).rejects.toMatchObject({
    code: 'FEATURE_OFF',
    data: { feature: 'vault' },
  });
});

test('it answers FEATURE_OFF to a passkey challenge for a reveal while the vault is off', async () => {
  const ctx = await setupTest();

  const challenge = ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', account: 'a7q2m9x4kd', op: 'reveal' },
  });

  await Promise.allSettled([challenge]);

  await expect(challenge).rejects.toMatchObject({
    code: 'FEATURE_OFF',
    data: { feature: 'vault' },
  });
});

test.each(['set_up', 'recovery_code'] as const)(
  'it answers FEATURE_OFF to a passkey challenge for a %s while the vault is off',
  async (op) => {
    const ctx = await setupTest();

    const challenge = ctx.client.passkeys.challenge({ for: { kind: 'locked_answer', op } });

    await Promise.allSettled([challenge]);

    await expect(challenge).rejects.toMatchObject({
      code: 'FEATURE_OFF',
      data: { feature: 'vault' },
    });
  },
);

test.each([
  [
    'setUpPasskey',
    (client: ReturnType<typeof buildTestClient>, passkey: Assertion) =>
      client.vault.setUpPasskey({ passkey, copy: 'A'.repeat(80) }),
  ],
  [
    'replaceRecoveryCode',
    (client: ReturnType<typeof buildTestClient>, passkey: Assertion) =>
      client.vault.replaceRecoveryCode({ passkey, recoveryCopy: 'A'.repeat(80) }),
  ],
] as const)(
  'it answers FEATURE_OFF to %s when no vault feature is mounted',
  async (_name, call) => {
    const ctx = await setupTest();

    const answer = call(ctx.client, {
      id: 'credential-plum',
      rawId: 'credential-plum',
      response: { clientDataJSON: 'AAAA', authenticatorData: 'AAAA', signature: 'AAAA' },
      clientExtensionResults: {},
      type: 'public-key',
    });

    await Promise.allSettled([answer]);

    await expect(answer).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
  },
);

test('it refuses vault.list from a caller with no session when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const client = buildTestClient(ctx.api.url, 'no-such-token', 'https://nixie.example.org');
  const answer = client.vault.list();

  await Promise.allSettled([answer]);

  await expect(answer).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
