import { expect, onTestFinished, test } from 'bun:test';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { network } from '@heynixie/mock-server';
import { waitForCondition } from '@heynixie/testing';
import { updateEnv } from '@zgeoff/testing';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const vapid = createECDH('prime256v1');
  const browser = createECDH('prime256v1');

  vapid.generateKeys();
  browser.generateKeys();

  // getPrivateKey drops a leading zero byte, and a VAPID private key is always 32 bytes
  const privateKey = Buffer.from(
    vapid.getPrivateKey().toString('hex').padStart(64, '0'),
    'hex',
  ).toString('base64url');

  const endpoint = 'https://push.example.test/send/browser-one';
  const requests: { headers: Headers; body: Uint8Array }[] = [];

  network.use(
    http.post(endpoint, async (info) => {
      const bytes = await info.request.arrayBuffer();

      requests.push({ headers: info.request.headers, body: new Uint8Array(bytes) });

      return new HttpResponse(null, { status: 201 });
    }),
  );

  const nixie = await startInProcessNixie({
    extraConfig: [
      'channels:',
      '  push:',
      '    client_url: https://nixie.example.org',
      `    vapid_public_key: ${vapid.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
      '    batch_seconds: 1',
    ],
    extraSecrets: ['settings:', `  vapid_private_key: ${privateKey}`],
  });

  const api = await createTestClient(nixie);

  await api.client.push.subscribe({
    endpoint,
    keys: {
      p256dh: browser.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  });

  const askToRemember = async () => {
    nixie.guest.addReplies(
      {
        toolUse: {
          name: 'memory.remember',
          input: { gist: 'a gist', topic: 'a topic', text: 'Plays squash daily' },
        },
      },
      { text: 'Noted.' },
    );

    await sendClientMessage(api.client, { text: 'I played squash today.' }, 'Noted.');
    await waitForCondition(() => requests.length > 0);
  };

  // a second notice starts only after the first round of sends has finished, so every send of the
  // first round has settled when this resolves
  const askToRememberAgain = async () => {
    nixie.guest.addReplies(
      {
        toolUse: {
          name: 'memory.remember',
          input: { gist: 'another gist', topic: 'another topic', text: 'Runs on Sundays' },
        },
      },
      { text: 'Noted again.' },
    );

    await sendClientMessage(api.client, { text: 'I ran on Sunday.' }, 'Noted again.');
    await waitForCondition(() => requests.length > 1);
  };

  const askToTakeOver = async () => {
    nixie.guest.addReplies(
      {
        toolUse: {
          name: 'computer.handover',
          input: { reason: 'a CAPTCHA blocks the sign-in' },
        },
      },
      { text: 'I need you to take over.' },
    );

    await sendClientMessage(
      api.client,
      { text: 'Sign in to the library.' },
      'I need you to take over.',
    );

    await waitForCondition(() => requests.length > 0);
  };

  return {
    nixie,
    api,
    askToTakeOver,
    privateKey,
    requests,
    askToRemember,
    askToRememberAgain,
    vapidPublicKey: vapid.getPublicKey().toString('base64url'),
  };
}

test('it sends a web push notice to a subscribed browser when a proposal waits and no client shows nixie', async () => {
  const ctx = await setupTest();

  await ctx.askToRemember();

  const [request] = ctx.requests;

  expect([
    ctx.requests.length,
    request?.headers.get('content-encoding'),
    request?.headers.get('urgency'),
    request?.headers.get('authorization')?.includes(`k=${ctx.vapidPublicKey}`),
  ]).toStrictEqual([1, 'aes128gcm', 'low', true]);
});

test('it sends one notice when an open ask to take over the computer is the only thing that waits', async () => {
  const ctx = await setupTest();

  await ctx.askToTakeOver();

  expect(ctx.requests).toHaveLength(1);
});

test('it keeps the VAPID private key out of the log, the data files and the log events', async () => {
  const ctx = await setupTest();

  await ctx.askToRemember();

  ctx.nixie.signalStop();

  const run = await ctx.nixie.waitForExit();
  const files = await ctx.nixie.readDataFiles();

  expect([
    JSON.stringify(run.records).includes(ctx.privateKey),
    files.filter((file) => file.text.includes(ctx.privateKey)).map((file) => file.name),
    JSON.stringify(ctx.nixie.readLogEvents()).includes(ctx.privateKey),
  ]).toStrictEqual([false, [], false]);
});

test('it offers the public key to a client that asks for it', async () => {
  const ctx = await setupTest();
  const key = await ctx.api.client.push.readKey();

  expect(key).toStrictEqual({ publicKey: ctx.vapidPublicKey });
});

test.each([{ noProxy: undefined }, { noProxy: '127.0.0.1' }, { noProxy: '*' }])(
  'it connects to no subscription whose host is a private address, and still sends to a public one, with NO_PROXY set to $noProxy',
  async (row) => {
    const ctx = await setupTest();

    updateEnv('NO_PROXY', row.noProxy);
    updateEnv('no_proxy', row.noProxy);

    const connections: number[] = [];

    const inside = createServer((socket) => {
      connections.push(1);
      socket.destroy();
    });

    await new Promise<void>((resolve) => {
      inside.listen(0, '127.0.0.1', resolve);
    });

    onTestFinished(() => {
      inside.close();
    });

    const address = inside.address();

    invariant(address !== null && typeof address === 'object', 'the server listens on a port');

    const other = createECDH('prime256v1');

    other.generateKeys();

    await ctx.api.client.push.subscribe({
      endpoint: `https://127.0.0.1:${String(address.port)}/send/inside`,
      keys: {
        p256dh: other.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    });

    await ctx.askToRemember();
    await ctx.askToRememberAgain();

    expect([connections.length, ctx.requests.length]).toStrictEqual([0, 2]);
  },
);
