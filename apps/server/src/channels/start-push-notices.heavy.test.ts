import { expect, onTestFinished, test } from 'bun:test';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import { network } from '@heynixie/mock-server';
import { waitForCondition } from '@heynixie/testing';
import { updateEnv } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { readPushNoticeText } from '../test-utils/read-push-notice-text';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const batchMs = 7000;
  const clock = createFakeClock({ startMs: Date.now() });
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
    features: ['computer'],
    clock,
    speech: buildFakeSpeechLayer(),
    extraRulesText: ['ask-remembering:', '  outcome: ask', '  tools: [memory.remember]'].join('\n'),
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

      await writeFile(
        join(root, 'voice', 'voice.yaml'),
        'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.05\n',
      );
    },
    extraConfig: [
      'voice:',
      '  provider: grok-voice',
      '  credential: deployment:speech',
      'channels:',
      '  push:',
      '    client_url: https://nixie.example.org',
      `    vapid_public_key: ${vapid.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
      `    batch_seconds: ${String(batchMs / 1000)}`,
    ],
    extraSecrets: [
      'connector_credentials:',
      '  speech: speech-key-a',
      'settings:',
      `  vapid_private_key: ${privateKey}`,
    ],
  });

  const api = await createTestClient(nixie);

  const authSecret = randomBytes(16);

  await api.client.push.subscribe({
    endpoint,
    keys: {
      p256dh: browser.getPublicKey().toString('base64url'),
      auth: authSecret.toString('base64url'),
    },
  });

  // sends a message, then has the model ask to remember a fact that cites it
  const askToRememberFrom = async (said: string, text: string, reply: string) => {
    nixie.guest.addReplies({ text: 'Ready.' });

    const sent = await sendClientMessage(api.client, { text: said }, 'Ready.');

    const message = sent.find((record) => record.kind === 'owner_message');

    invariant(message, 'the log holds the message the fact cites');

    nixie.guest.addReplies(
      {
        toolUse: {
          name: 'memory.remember',
          input: { gist: text, topic: 'sport', text, eventIDs: [String(message.sequence)] },
        },
      },
      { text: reply },
    );

    await sendClientMessage(api.client, { text: 'Note it.' }, reply);
  };

  const askToRememberOnly = () =>
    askToRememberFrom('I played squash today.', 'Plays squash daily', 'Noted.');

  let closedBatches = 0;

  // lets the next batch window of the notifier close, then waits for the notices of that round
  const waitForNotices = async (count: number) => {
    closedBatches += 1;

    await waitForCondition(
      () => clock.delays.filter((delay) => delay === batchMs).length >= closedBatches,
    );

    clock.advance(batchMs);

    await waitForCondition(() => requests.length >= count);
  };

  const askToRemember = async () => {
    await askToRememberOnly();
    await waitForNotices(1);
  };

  // a second notice starts only after the first round of sends has finished, so every send of the
  // first round has settled when this resolves
  const askToRememberAgain = async () => {
    await askToRememberFrom('I ran on Sunday.', 'Runs on Sundays', 'Noted again.');
    await waitForNotices(2);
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

    await waitForNotices(1);
  };

  const deferFirstProposal = async () => {
    const listed = await api.client.approvals.listItems();

    const [item] = listed.items;

    invariant(item, 'a proposal waits');

    await api.client.approvals.answerProposal({
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
      choice: 'defer',
      deferUntil: new Date(clock.now() + 2 * 60 * 60 * 1000),
      clientActionID: crypto.randomUUID(),
    });
  };

  const startLiveCall = async () => {
    const started = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

    await api.client.calls.connect({ callID: started.callID });

    return started.callID;
  };

  return {
    clock,
    batchMs,
    waitForNotices,
    nixie,
    api,
    askToTakeOver,
    startLiveCall,
    hangUp: (callID: string) =>
      api.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() }),
    deferFirstProposal,
    readNoticeTexts: () =>
      requests.map((request) => readPushNoticeText(request.body, browser, authSecret)),
    privateKey,
    requests,
    askToRemember,
    askToRememberOnly,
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

test('it names one thing in a notice once one of two proposals is deferred', async () => {
  const ctx = await setupTest();

  await ctx.askToRemember();
  await ctx.askToRememberAgain();
  await ctx.deferFirstProposal();
  await ctx.waitForNotices(3);

  expect(ctx.readNoticeTexts().at(-1)).toContain('1 thing');
});

test('it sends no notice while a call is live, and sends it once the call ends', async () => {
  const ctx = await setupTest();
  const callID = await ctx.startLiveCall();

  await ctx.askToRememberOnly();

  const countBatchWaits = () => ctx.clock.delays.filter((delay) => delay === ctx.batchMs).length;

  await waitForCondition(() => countBatchWaits() === 1);

  ctx.clock.advance(ctx.batchMs);

  // the window closed, found the call live, and waits one more batch
  await waitForCondition(() => countBatchWaits() === 2);

  const whileLive = ctx.requests.length;

  await ctx.hangUp(callID);

  ctx.clock.advance(ctx.batchMs);

  await waitForCondition(() => ctx.requests.length > 0);

  expect([whileLive, ctx.requests.length]).toStrictEqual([0, 1]);
});
