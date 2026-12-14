import { expect, test } from 'bun:test';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import { network } from '@heynixie/mock-server';
import { waitForCondition } from '@heynixie/testing';
import { HttpResponse, http } from 'msw';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { readPushNoticeText } from '../test-utils/read-push-notice-text';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

interface RingNixieOptions {
  // the rule file that the definitions hold
  readonly rules: string;

  // the config lines beside the voice section, such as the push section
  readonly extraConfig: readonly string[];
}

function setupTest() {
  const vapid = createECDH('prime256v1');
  const browser = createECDH('prime256v1');
  const authSecret = randomBytes(16);

  vapid.generateKeys();
  browser.generateKeys();

  // getPrivateKey drops a leading zero byte, and a VAPID private key is always 32 bytes
  const privateHex = vapid.getPrivateKey().toString('hex').padStart(64, '0');
  const privateKey = Buffer.from(privateHex, 'hex').toString('base64url');

  const endpoints = [
    'https://push.example.test/send/phone',
    'https://push.example.test/send/laptop',
  ];

  const requests: { endpoint: string; body: Uint8Array }[] = [];

  const handlers = endpoints.map((endpoint) =>
    http.post(endpoint, async (info) => {
      const bytes = await info.request.arrayBuffer();

      requests.push({ endpoint, body: new Uint8Array(bytes) });

      return new HttpResponse(null, { status: 201 });
    }),
  );

  network.use(...handlers);

  const contentSchema = z.array(z.object({ text: z.string() }));
  const structuredSchema = z.record(z.string(), z.unknown());

  const resultSchema = z.object({
    isError: z.boolean().optional(),
    content: contentSchema,
    structuredContent: structuredSchema.optional(),
  });

  const startNixie = async (options: RingNixieOptions) => {
    const nixie = await startInProcessNixie({
      speech: buildFakeSpeechLayer(),
      beforeStart: async (files) => {
        const root = join(dirname(files.dataDir), 'definitions');

        await mkdir(join(root, 'voice'));
        await mkdir(join(root, 'rules'), { recursive: true });
        await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

        await writeFile(
          join(root, 'voice', 'voice.yaml'),
          'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.05\n',
        );

        await writeFile(join(root, 'rules', 'ring.yaml'), options.rules);
      },
      extraConfig: [
        'voice:',
        '  provider: grok-voice',
        '  credential: deployment:speech',
        ...options.extraConfig,
      ],
      extraSecrets: [
        'connector_credentials:',
        '  speech: speech-key-a',
        'settings:',
        `  vapid_private_key: ${privateKey}`,
      ],
    });

    const api = await createTestClient(nixie);

    return {
      subscribeBoth: async () => {
        for (const endpoint of endpoints) {
          await api.client.push.subscribe({
            endpoint,
            keys: {
              p256dh: browser.getPublicKey().toString('base64url'),
              auth: authSecret.toString('base64url'),
            },
          });
        }
      },
      askToRing: async () => {
        nixie.guest.addReplies(
          { toolUse: { name: 'call.ring', input: { reason: 'The frost warning moved up.' } } },
          { text: 'Ringing.' },
        );

        await sendClientMessage(api.client, { text: 'Ring me about the frost.' }, 'Ringing.');
      },
      readRingResults: () =>
        nixie.toolResults
          .filter((entry) => entry.name === 'call.ring')
          .map((entry) => resultSchema.parse(JSON.parse(entry.result))),
      readCallTaskStates: async () => {
        const listed = await api.client.tasks.list();

        return listed.tasks.filter((task) => task.runner === 'call').map((task) => task.state);
      },
    };
  };

  return {
    requests,
    startNixie,
    pushConfig: [
      'channels:',
      '  push:',
      '    client_url: https://nixie.example.org',
      `    vapid_public_key: ${vapid.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
    ],
    readNoticeTexts: () =>
      requests.map((request) => readPushNoticeText(request.body, browser, authSecret)),
  };
}

test('it rings each subscribed browser with the fixed sentence, and answers the call ID', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixie({ rules: '', extraConfig: ctx.pushConfig });

  await nixie.subscribeBoth();
  await nixie.askToRing();

  await waitForCondition(() => ctx.requests.length === 2);

  const states = await nixie.readCallTaskStates();

  expect({
    results: nixie.readRingResults().map((result) => result.structuredContent),
    endpoints: ctx.requests.map((request) => request.endpoint).toSorted(),
    texts: ctx.readNoticeTexts(),
    states: states.length,
  }).toStrictEqual({
    results: [{ callID: expect.any(String), ringing: true }],
    endpoints: ['https://push.example.test/send/laptop', 'https://push.example.test/send/phone'],
    texts: ['nixie is calling', 'nixie is calling'],
    states: 1,
  });
});

test('it answers no_device and sends nothing when the config has no push section', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixie({ rules: '', extraConfig: [] });

  await nixie.askToRing();

  expect([
    nixie.readRingResults().map((result) => result.structuredContent),
    ctx.requests,
  ]).toStrictEqual([[{ refused: 'no_device' }], []]);
});

test('it rings nobody and starts no call when a deny rule names call.ring', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixie({
    rules: 'no-ring:\n  outcome: deny\n  tools: [call.ring]\n',
    extraConfig: ctx.pushConfig,
  });

  await nixie.subscribeBoth();
  await nixie.askToRing();

  const states = await nixie.readCallTaskStates();

  expect({ results: nixie.readRingResults(), requests: ctx.requests, states }).toStrictEqual({
    results: [
      {
        isError: true,
        content: [{ text: 'Not allowed by rule `no-ring` (r1): **Deny** `call.ring`.' }],
      },
    ],
    requests: [],
    states: [],
  });
});
