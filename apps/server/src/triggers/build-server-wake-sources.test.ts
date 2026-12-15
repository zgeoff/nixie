import { expect, test } from 'bun:test';
import { startTestPhone, startTestPhoneSource } from '@heynixie/phone/test-utils';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { readTestTriggerRows, seedWakeRule } from '@heynixie/triggers/test-utils';
import { runWakeFlush } from '@heynixie/triggers/wake';
import { buildServerWakeSources } from './build-server-wake-sources';

async function setupTest() {
  const phone = await startTestPhone();

  return { ...phone, seed: buildTaskSeeder({ context: phone.tasks }) };
}

test('it keeps each server’s own mailbox and phone sources when another server disables them', () => {
  const enabled = buildServerWakeSources({ mail: {}, phone: {} });
  const disabled = buildServerWakeSources({});

  expect(
    [enabled, disabled, enabled].map((sources) => [
      sources.mail.get('mail'),
      sources.texts.get('phone')?.sourceID,
    ]),
  ).toStrictEqual([
    ['mail', 'phone'],
    [undefined, undefined],
    ['mail', 'phone'],
  ]);
});

test('it holds a stored text with the phone off and wakes once after the phone returns', async () => {
  const ctx = await setupTest();

  await ctx.seed.conversationStep();

  const active = { ...ctx.core, wakeSources: buildServerWakeSources({ phone: {} }) };
  const inactive = { ...ctx.core, wakeSources: buildServerWakeSources({}) };

  await seedWakeRule(ctx, { mailbox: { kind: 'source', sourceID: 'phone' }, windowMs: 60_000 });
  await startTestPhoneSource({ ...ctx, core: active });

  await waitForCondition(async () => {
    const rows = await readTestTriggerRows(ctx);

    return rows.sources.length === 1;
  });

  ctx.clock.advance(1000);
  ctx.provider.deliver({ from: 'Kiln', body: 'Clay dry.' });
  ctx.provider.deliver({ from: 'Kiln', body: 'Clay fired.' });
  ctx.clock.advance(ctx.context.settings.pollIntervalMs);

  await waitForCondition(async () => {
    const rows = await readTestTriggerRows(ctx);

    return rows.held.length === 1;
  });

  ctx.clock.advance(60_000);

  const off = await runWakeFlush(inactive, { liveSources: [] });
  const on = await runWakeFlush(active, { liveSources: [] });
  const again = await runWakeFlush(active, { liveSources: [] });

  expect([off, on, again]).toStrictEqual([0, 1, 0]);
});
