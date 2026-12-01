import { expect, test } from 'bun:test';
import { readPushSubscriptions } from '@heynixie/channels';
import { buildTestClient, createDeviceSession, startTestAPI } from '../test-utils';
import type { APISettings } from '../types';
import { defaultAPISettings } from '../utils/default-api-settings';

async function setupTest(settings: APISettings) {
  const api = await startTestAPI(settings);
  const owner = await createDeviceSession(api.context, 'laptop');

  return {
    api,
    client: buildTestClient(api.url, owner.token),
    subscription: {
      endpoint: 'https://push.example.test/send/abc',
      keys: { p256dh: 'browser-key', auth: 'browser-secret' },
    },
    readStored: () => readPushSubscriptions(api.context.log.writer.db),
  };
}

test('#readKey answers the public key that a browser subscribes with', async () => {
  const ctx = await setupTest({ ...defaultAPISettings, push: { publicKey: 'vapid-public' } });
  const key = await ctx.client.push.readKey();

  expect(key).toStrictEqual({ publicKey: 'vapid-public' });
});

test('#readKey answers null while nixie sends no web push', async () => {
  const ctx = await setupTest(defaultAPISettings);
  const key = await ctx.client.push.readKey();

  expect(key).toStrictEqual({ publicKey: null });
});

test('#subscribe stores the subscription of the calling browser', async () => {
  const ctx = await setupTest({ ...defaultAPISettings, push: { publicKey: 'vapid-public' } });

  await ctx.client.push.subscribe(ctx.subscription);

  const stored = await ctx.readStored();

  expect(stored).toStrictEqual([
    { endpoint: ctx.subscription.endpoint, p256dh: 'browser-key', auth: 'browser-secret' },
  ]);
});

test('#subscribe refuses a subscription while nixie sends no web push', async () => {
  const ctx = await setupTest(defaultAPISettings);

  const error = await ctx.client.push
    .subscribe(ctx.subscription)
    .catch((error_: unknown) => error_);

  expect(error).toMatchObject({ code: 'NOT_CONFIGURED' });
});

test('#subscribe refuses an endpoint that is not https', async () => {
  const ctx = await setupTest({ ...defaultAPISettings, push: { publicKey: 'vapid-public' } });

  const error = await ctx.client.push
    .subscribe({ ...ctx.subscription, endpoint: 'http://push.example.test/a' })
    .catch((error_: unknown) => error_);

  expect(error).toMatchObject({ code: 'BAD_REQUEST' });
});

test('#subscribe refuses a call with no session', async () => {
  const ctx = await setupTest({ ...defaultAPISettings, push: { publicKey: 'vapid-public' } });

  const error = await buildTestClient(ctx.api.url)
    .push.subscribe(ctx.subscription)
    .catch((error_: unknown) => error_);

  expect(error).toMatchObject({ code: 'UNAUTHORIZED' });
});
