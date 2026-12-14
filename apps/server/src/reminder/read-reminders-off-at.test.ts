import { expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { waitForCondition } from '@heynixie/testing';
import { safe } from '@orpc/client';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

test('it refuses both reminder operations when the feature is off', async () => {
  const ctx = await startInProcessNixie({ extraConfig: ['reminders: null'] });
  const api = await createTestClient(ctx);
  const status = await api.client.nixie.read();
  const list = await safe(api.client.reminders.list());
  const cancel = await safe(api.client.reminders.cancel({ reminder: 'sample' }));

  const off = { code: 'FEATURE_OFF', data: { feature: 'reminders' } };

  expect(status.features).not.toContain('reminders');
  expect(list.error).toMatchObject(off);
  expect(cancel.error).toMatchObject(off);
});

test.each([
  ['reminders: null', 0, 'skipped'],
  ['reminders: {}', 0, 'fired'],
  ['reminders: null', 90, 'fired'],
] as const)(
  'it starts with %s after %i minutes and marks the one-time reminder as %s',
  async (setting, minutesBeforeStart, expected) => {
    const clock = createFakeClock({ startMs: Date.parse('2027-05-08T10:00:00Z') });

    const ctx = await startInProcessNixie({ clock });
    const api = await createTestClient(ctx);
    const config = await readFile(ctx.configPath, 'utf8');

    ctx.guest.addReplies(
      {
        toolUse: {
          name: 'reminder.set',
          input: {
            name: 'Ceramics',
            note: 'Check the wheel.',
            trigger: { at: '2027-05-08T11:00:00Z' },
          },
        },
      },
      { text: 'Scheduled.' },
    );

    await sendClientMessage(api.client, { text: 'Schedule a wheel check.' }, 'Scheduled.');

    ctx.signalStop();

    await ctx.exited;

    clock.advance(minutesBeforeStart * 60_000);

    await writeFile(ctx.configPath, `${config}\n${setting}\n`);

    const middle = ctx.startAgain();

    await middle.waitForLogEvent('ready');

    middle.signalStop();

    await middle.exited;

    clock.advance((120 - minutesBeforeStart) * 60_000);

    await writeFile(ctx.configPath, config);

    const enabled = middle.startAgain();

    enabled.guest.addReplies({ text: 'The wheel check is due.' });

    const again = await createTestClient(enabled, { token: api.token });

    await waitForCondition(async () => {
      const page = await again.client.reminders.list();

      return page.reminders[0]?.state === expected;
    });

    const page = await again.client.reminders.list();

    expect(page.reminders).toMatchObject([{ name: 'Ceramics', state: expected, next: null }]);

    const count = expected === 'skipped' ? 0 : 1;

    expect(page.reminders[0]?.recentFires).toHaveLength(count);
  },
);
