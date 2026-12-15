import { expect, test } from 'bun:test';
import { startTestPhone, startTestPhoneSource } from '@heynixie/phone/test-utils';
import { buildTaskSeeder } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { readTestTriggerRows, seedWakeRule } from '@heynixie/triggers/test-utils';
import { runWakeFlush } from '@heynixie/triggers/wake';
import { buildMailContributions } from '../mail/build-mail-contributions';
import { buildPhoneContributions } from '../phone/build-phone-contributions';
import { buildServerWakeSources } from './build-server-wake-sources';

async function setupTest() {
  const phone = await startTestPhone();

  return { ...phone, seed: buildTaskSeeder({ context: phone.tasks }) };
}

test('it keeps each server’s own mailbox and phone sources when another server disables them', () => {
  const enabled = buildServerWakeSources([
    ...buildMailContributions({ wake_rules: { window: 900_000, reply_expiry: 604_800_000 } }),
    ...buildPhoneContributions(),
  ]);

  const disabled = buildServerWakeSources([]);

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

test.each([
  { title: 'holds a text while the phone is off', prior: [], enabled: false, wakes: 0 },
  {
    title: 'wakes for a held text after the phone returns',
    prior: [false],
    enabled: true,
    wakes: 1,
  },
  { title: 'does not wake twice for a held text', prior: [false, true], enabled: true, wakes: 0 },
])('it $title', async (row) => {
  const ctx = await setupTest();

  await ctx.seed.conversationStep();

  const active = { ...ctx.core, wakeSources: buildServerWakeSources(buildPhoneContributions()) };
  const inactive = { ...ctx.core, wakeSources: buildServerWakeSources([]) };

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

  for (const enabled of row.prior) {
    const previous = enabled ? active : inactive;

    await runWakeFlush(previous, { liveSources: [] });
  }

  const current = row.enabled ? active : inactive;

  const wakes = await runWakeFlush(current, { liveSources: [] });

  expect(wakes).toBe(row.wakes);
});
