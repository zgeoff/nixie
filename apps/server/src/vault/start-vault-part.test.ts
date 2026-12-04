import { expect, test } from 'bun:test';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest(extraConfig: readonly string[]) {
  const origin = 'https://nixie.example.org';

  const nixie = await startInProcessNixie({ extraConfig });
  const api = await createTestClient(nixie);

  const client = buildTestClient(api.url, api.token, origin);

  return {
    client,
    registerPasskey: async () => {
      const issued = await runHostCommand(nixie.configPath, ['passkey-code']);

      const code = issued.stdout.split('\n')[0] ?? '';

      const authenticator = await createTestAuthenticator();
      const registration = await client.passkeys.registrationOptions({ code });
      const response = await authenticator.register(registration.options, { origin });

      await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });
    },
  };
}

test('it issues a challenge for a vault write and for a reveal where the vault section is set', async () => {
  const ctx = await setupTest(['vault: {}']);

  await ctx.registerPasskey();

  const write = await ctx.client.passkeys.challenge({
    for: { kind: 'vault_write', request: { op: 'group_add', name: 'club' } },
  });

  const reveal = await ctx.client.passkeys.challenge({
    for: { kind: 'locked_answer', account: 'forum', op: 'reveal' },
  });

  expect([typeof write.options.challenge, typeof reveal.options.challenge]).toStrictEqual([
    'string',
    'string',
  ]);
});

test.each([
  { kind: 'vault_write', request: { op: 'group_add', name: 'club' } },
  { kind: 'locked_answer', account: 'forum', op: 'reveal' },
] as const)('it refuses a $kind challenge where there is no vault section', async (asked) => {
  const ctx = await setupTest([]);

  await ctx.registerPasskey();

  const issued = ctx.client.passkeys.challenge({ for: asked });

  await Promise.allSettled([issued]);

  expect(issued).rejects.toMatchObject({ code: 'FEATURE_OFF' });
});

test('it starts a deployment with its default group before any vault call', async () => {
  const ctx = await setupTest(['vault:', '  default_group: household']);
  const listed = await ctx.client.vault.groups.list({});

  expect(listed.groups).toMatchObject([{ name: 'household', isDefault: true, entries: 0 }]);
});
