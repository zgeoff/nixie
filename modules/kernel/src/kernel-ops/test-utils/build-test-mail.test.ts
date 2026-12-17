import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestMail } from './build-test-mail.ts';
import type { MailIntent } from './build-test-mail.ts';

async function setupTest() {
  const delivered: MailIntent[] = [];

  const host = await startTestHost({ features: [buildTestMail(delivered)] });

  return { delivered, capability: host.capability(['mail.post']) };
}

test('it delivers a posted note once through its send', async () => {
  const ctx = await setupTest();

  await ctx.capability.act('mail.post', { to: 'ana@example.test', text: 'hello' });

  await waitFor(() => {
    expect(ctx.delivered).toStrictEqual([{ to: 'ana@example.test', text: 'hello' }]);
  });
});

test('it refuses an address at blocked.test with a sentence for the user', async () => {
  const ctx = await setupTest();
  const posted = await ctx.capability.act('mail.post', { to: 'cy@blocked.test', text: 'hello' });

  expect(posted).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { blocked: 'cy@blocked.test' },
    sentence: 'cy@blocked.test takes no mail from nixie.',
  });
});
