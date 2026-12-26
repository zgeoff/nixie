import { expect, test } from 'bun:test';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

async function setupTest() {
  const host = await startPasskeyHost();

  return { ...host, laptop: await host.signIn('Laptop') };
}

test('it counts as a touch, and gives the lock its next number', async () => {
  const ctx = await setupTest();

  await ctx.call('devices.set-auto-lock', { afterMinutes: 10 }, ctx.laptop);

  const lock = await ctx.call('devices.read-lock', {}, ctx.laptop);

  expect(lock).toStrictEqual({
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 10,
    locksAtMs: ctx.clock.now() + 600_000,
    nowMs: ctx.clock.now(),
  });
});

test.each([0, 1441, 1.5, 'ten'])(
  'it refuses %p minutes, and says what it takes',
  async (minutes) => {
    const ctx = await setupTest();

    const refused = await ctx
      .capability()
      .actByName('devices.set-auto-lock', { afterMinutes: minutes });

    expect(refused).toMatchObject({
      kind: 'invalid',
      issues: [
        {
          message:
            'set afterMinutes to a whole number of minutes from 1 to 1440, or null for never',
        },
      ],
    });
  },
);

test('it refuses an action that no browser asked for', async () => {
  const ctx = await setupTest();
  const refused = await ctx.act('devices.set-auto-lock', { afterMinutes: 10 });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'wrong-session' } });
});
