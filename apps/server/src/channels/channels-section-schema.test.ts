import { expect, test } from 'bun:test';
import { channelsSectionSchema } from './channels-section-schema';

function setupTest() {
  const push = {
    client_url: 'https://nixie.example.org',
    vapid_public_key: 'B'.repeat(87),
    vapid_private_key: 'deployment:vapid_private_key',
  };

  return { push };
}

test('it fills the presence and batch windows of a push section', () => {
  const ctx = setupTest();
  const parsed = channelsSectionSchema.parse({ push: ctx.push });

  expect(parsed.push).toStrictEqual({ ...ctx.push, presence_seconds: 120, batch_seconds: 30 });
});

test('it refuses a VAPID public key of the wrong length', () => {
  const ctx = setupTest();

  const result = channelsSectionSchema.safeParse({
    push: { ...ctx.push, vapid_public_key: 'B'.repeat(86) },
  });

  expect(result.success).toBe(false);
});

test('it refuses a private key written in the config in place of a reference', () => {
  const ctx = setupTest();

  const result = channelsSectionSchema.safeParse({
    push: { ...ctx.push, vapid_private_key: 'C'.repeat(43) },
  });

  expect(result.success).toBe(false);
});
