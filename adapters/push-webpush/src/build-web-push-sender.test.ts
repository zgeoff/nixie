import { expect, test } from 'bun:test';
import { createECDH, randomBytes } from 'node:crypto';
import { network } from '@heynixie/mock-server';
import { HttpResponse, http } from 'msw';
import { buildWebPushSender } from './build-web-push-sender';

function setupTest() {
  const endpoint = 'https://push.example.test/send/abc';
  const vapidPair = createECDH('prime256v1');
  const browserPair = createECDH('prime256v1');

  vapidPair.generateKeys();
  browserPair.generateKeys();

  // getPrivateKey drops a leading zero byte, and a VAPID private key is always 32 bytes
  const privateKeyHex = vapidPair.getPrivateKey().toString('hex').padStart(64, '0');

  const vapid = {
    subject: 'https://nixie.example.org',
    publicKey: vapidPair.getPublicKey().toString('base64url'),
    privateKey: Buffer.from(privateKeyHex, 'hex').toString('base64url'),
  };

  const target = {
    endpoint,
    p256dh: browserPair.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };

  const requests: { headers: Headers; body: Uint8Array }[] = [];

  const answer = (status: number, headers: Record<string, string> = {}) => {
    network.use(
      http.post(endpoint, async (info) => {
        const bytes = await info.request.arrayBuffer();

        requests.push({ headers: info.request.headers, body: new Uint8Array(bytes) });

        return new HttpResponse(null, { status, headers });
      }),
    );
  };

  return {
    vapid,
    target,
    requests,
    answer,
    notice: {
      level: 'loud',
      count: 3,
      sentence: 'items',
      link: 'https://nixie.example.org/proposals',
    } as const,
    sender: buildWebPushSender({
      vapid,
      fetch: globalThis.fetch,
      isPublicHost: (host) => Promise.resolve(host !== 'internal.example.test'),
    }),
    senderFor: (isPublicHost: (host: string) => Promise<boolean>) =>
      buildWebPushSender({ vapid, fetch: globalThis.fetch, isPublicHost }),
  };
}

test('it sends an encrypted notice that the push service accepts, signed with the VAPID key', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  const result = await ctx.sender.send(ctx.target, ctx.notice);

  const [request] = ctx.requests;
  const authorization = request?.headers.get('authorization');

  expect([
    result,
    request?.headers.get('content-encoding'),
    request?.headers.get('urgency'),
    authorization?.startsWith('vapid t='),
    authorization?.includes(`k=${ctx.vapid.publicKey}`),
  ]).toStrictEqual([{ status: 'sent' }, 'aes128gcm', 'high', true, true]);
});

test('it posts nothing to an endpoint whose host is not public', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  const result = await ctx.sender.send(
    { ...ctx.target, endpoint: 'https://internal.example.test/send/abc' },
    ctx.notice,
  );

  expect([result, ctx.requests.length]).toStrictEqual([{ status: 'failed' }, 0]);
});

test('it asks about the host of the endpoint only', async () => {
  const ctx = setupTest();
  const asked: string[] = [];

  ctx.answer(201);

  await ctx
    .senderFor((host) => {
      asked.push(host);

      return Promise.resolve(true);
    })
    .send(ctx.target, ctx.notice);

  expect(asked).toStrictEqual(['push.example.test']);
});

test('it keeps the text of the notice out of the request', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  await ctx.sender.send(ctx.target, ctx.notice);

  const [request] = ctx.requests;

  expect(Buffer.from(request?.body ?? []).toString('latin1')).not.toContain('things for you');
});

test('it keeps the private key out of the request', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  await ctx.sender.send(ctx.target, ctx.notice);

  const [request] = ctx.requests;
  const headers = JSON.stringify([...(request?.headers.entries() ?? [])]);
  const body = Buffer.from(request?.body ?? []).toString('latin1');

  expect([
    headers.includes(ctx.vapid.privateKey),
    body.includes(ctx.vapid.privateKey),
  ]).toStrictEqual([false, false]);
});

test('it asks for a low urgency on a quiet notice', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  await ctx.sender.send(ctx.target, { ...ctx.notice, level: 'quiet' });

  const [request] = ctx.requests;

  expect(request?.headers.get('urgency')).toBe('low');
});

test.each([404, 410])(
  'it reports a subscription that the push service answers %d as gone',
  async (status) => {
    const ctx = setupTest();

    ctx.answer(status);

    const result = await ctx.sender.send(ctx.target, ctx.notice);

    expect(result).toStrictEqual({ status: 'gone' });
  },
);

test('it reports the wait that a 429 names', async () => {
  const ctx = setupTest();

  ctx.answer(429, { 'retry-after': '7' });

  const result = await ctx.sender.send(ctx.target, ctx.notice);

  expect(result).toStrictEqual({ status: 'retry', afterMs: 7000 });
});

test('it reports a retry with a default wait for a 503 that names none', async () => {
  const ctx = setupTest();

  ctx.answer(503);

  const result = await ctx.sender.send(ctx.target, ctx.notice);

  expect(result).toStrictEqual({ status: 'retry', afterMs: 30_000 });
});

test('it reports a failure for a 400', async () => {
  const ctx = setupTest();

  ctx.answer(400);

  const result = await ctx.sender.send(ctx.target, ctx.notice);

  expect(result).toStrictEqual({ status: 'failed' });
});

test('it reports a failure, and sends nothing, for a subscription whose keys are not keys', async () => {
  const ctx = setupTest();

  ctx.answer(201);

  const result = await ctx.sender.send({ ...ctx.target, p256dh: 'not-a-key' }, ctx.notice);

  expect([result, ctx.requests]).toStrictEqual([{ status: 'failed' }, []]);
});
