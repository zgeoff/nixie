import { expect, test } from 'bun:test';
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

  const listed = ctx.client.vault.list({});

  await Promise.allSettled([listed]);

  expect(listed).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('#groups.add answers FEATURE_OFF when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const added = ctx.client.vault.groups.add({ name: 'household' });

  await Promise.allSettled([added]);

  expect(added).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('#reveal answers FEATURE_OFF when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const revealed = ctx.client.vault.reveal({ account: 'a7q2m9x4kd' });

  await Promise.allSettled([revealed]);

  expect(revealed).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('it answers FEATURE_OFF to a passkey challenge for a vault change while the vault is off', async () => {
  const ctx = await setupTest();

  const challenge = ctx.client.passkeys.challenge({
    for: { kind: 'vault_write', request: { op: 'group_add', name: 'household' } },
  });

  await Promise.allSettled([challenge]);

  expect(challenge).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('it answers FEATURE_OFF to a passkey challenge for a reveal while the vault is off', async () => {
  const ctx = await setupTest();

  const challenge = ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', account: 'a7q2m9x4kd', op: 'reveal' },
  });

  await Promise.allSettled([challenge]);

  expect(challenge).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'vault' } });
});

test('it refuses vault.list from a caller with no session when no vault feature is mounted', async () => {
  const ctx = await setupTest();

  const client = buildTestClient(ctx.api.url, 'no-such-token', 'https://nixie.example.org');
  const answer = client.vault.list({});

  await Promise.allSettled([answer]);

  expect(answer).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
