import { expect, test } from 'bun:test';
import { createECDH, randomBytes } from 'node:crypto';
import { network } from '@heynixie/mock-server';
import { buildWebPushSender } from '@heynixie/push-webpush';
import { HttpResponse, http } from 'msw';
import { readPushNoticeText } from './read-push-notice-text';

function setupTest() {
  const endpoint = 'https://push.example.test/send/abc';
  const vapidPair = createECDH('prime256v1');
  const browser = createECDH('prime256v1');
  const auth = randomBytes(16);

  vapidPair.generateKeys();
  browser.generateKeys();

  const bodies: Uint8Array[] = [];

  network.use(
    http.post(endpoint, async (info) => {
      const bytes = await info.request.arrayBuffer();

      bodies.push(new Uint8Array(bytes));

      return new HttpResponse(null, { status: 201 });
    }),
  );

  return {
    browser,
    auth,
    bodies,
    send: () =>
      buildWebPushSender({
        vapid: {
          subject: 'https://nixie.example.org',
          publicKey: vapidPair.getPublicKey().toString('base64url'),
          privateKey: Buffer.from(
            vapidPair.getPrivateKey().toString('hex').padStart(64, '0'),
            'hex',
          ).toString('base64url'),
        },
        fetch: globalThis.fetch,
      }).send(
        {
          endpoint,
          p256dh: browser.getPublicKey().toString('base64url'),
          auth: auth.toString('base64url'),
        },
        {
          level: 'quiet',
          count: 2,
          sentence: 'items',
          link: 'https://nixie.example.org/proposals',
        },
      ),
  };
}

test('#readPushNoticeText reads the text of a notice that the sender encrypted', async () => {
  const ctx = await setupTest();

  await ctx.send();

  const [body] = ctx.bodies;

  expect(readPushNoticeText(body ?? new Uint8Array(), ctx.browser, ctx.auth)).toContain('2 things');
});
