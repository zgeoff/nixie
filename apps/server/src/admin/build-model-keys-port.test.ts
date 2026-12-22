import { expect, test } from 'bun:test';
import type { TestAuthenticator } from '@heynixie/api/test-utils';
import { buildTestClient, createTestAuthenticator } from '@heynixie/api/test-utils';
import { buildHostHeldName } from '@heynixie/credentials';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import type { LogRecord } from '@heynixie/log/records';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import type { SecretSpec } from '@heynixie/sandbox';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { buildModelKeysPort } from './build-model-keys-port';

async function setupTest() {
  const credentials = await createTestCredentials({});

  const chat = buildMockLoopProfile({ id: 'chat', credential: 'stored:work-key' });
  const worker = buildMockLoopProfile({ id: 'worker', credential: 'stored:work-key' });
  const other = buildMockLoopProfile({ id: 'other', credential: 'deployment:anthropic' });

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
    sandboxes: {
      probeSecret: () => Promise.resolve(false),
      addSecret: (secret: SecretSpec) => {
        added.push(secret);

        return Promise.resolve();
      },
    },
    startDeployment: async () => {
      const origin = 'https://nixie.example.org';
      const grantSchema = z.object({ reference: z.string(), fingerprint: z.string() });

      const conversationSpecSchema = z.object({
        kind: z.literal('conversation'),
        grants: z.array(grantSchema),
      });

      // a deployment whose conversation profile names a key that no one has stored yet
      const nixie = await startInProcessNixie({
        modelCredential: 'stored',
      });

      const api = await createTestClient(nixie);

      const client = buildTestClient(api.url, api.token, origin);

      return {
        nixie,
        client,
        writeModelKey: async (authenticator: TestAuthenticator, key: string) => {
          const issued = await client.passkeys.challenge({
            for: { kind: 'admin', action: 'set_model_key', target: 'work-key' },
          });

          const passkey = await authenticator.assert(issued.options, { origin });

          return client.admin.setModelKey({ name: 'work-key', key, passkey });
        },
        readConversationGrants: (records: readonly LogRecord[]) =>
          records
            .filter((record) => record.kind === 'sandbox.created')
            .flatMap(
              (record) =>
                conversationSpecSchema.safeParse(record.payload['spec']).data?.grants ?? [],
            )
            .map((grant) => [grant.reference, grant.fingerprint]),
        registerPasskey: async () => {
          const issued = await runHostCommand(nixie.configPath, ['passkey-code']);

          const code = issued.stdout.split('\n')[0] ?? '';

          const authenticator = await createTestAuthenticator();
          const registration = await client.passkeys.registrationOptions({ code });
          const response = await authenticator.register(registration.options, { origin });

          await client.passkeys.register({ clientActionID: crypto.randomUUID(), response });

          return authenticator;
        },
      };
    },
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
    written: { kind: 'unknown_name' },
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
      fingerprint: written.kind === 'stored' ? written.fingerprint : null,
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
          credential: ctx.chat.credential,
          heldBy: 'credential',
          header: 'x-api-key',
          host: new URL(ctx.chat.baseURL).hostname,
        }),
    ),
  ).toBe(false);
});

test('it runs a conversation turn on a key stored from the admin page, and on its replacement', async () => {
  const ctx = await setupTest();
  const deployment = await ctx.startDeployment();
  const authenticator = await deployment.registerPasskey();
  const first = await deployment.writeModelKey(authenticator, 'not-a-real-key-1');

  deployment.nixie.guest.addKindReplies('conversation', { text: 'The first answer.' });

  await sendClientMessage(deployment.client, { text: 'Are you there?' }, 'The first answer.');

  const second = await deployment.writeModelKey(authenticator, 'not-a-real-key-2');

  deployment.nixie.guest.addKindReplies('conversation', { text: 'The second answer.' });

  await sendClientMessage(deployment.client, { text: 'And now?' }, 'The second answer.');

  deployment.nixie.signalStop();

  const run = await deployment.nixie.waitForExit();

  const granted = deployment.readConversationGrants(run.records);

  expect(granted).toStrictEqual([
    ['stored:work-key', first.fingerprint],
    ['stored:work-key', second.fingerprint],
  ]);
});
