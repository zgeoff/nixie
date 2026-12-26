import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { signInDevice } from './sign-in-device.ts';
import { startNotifiedNixie } from './start-notified-nixie.ts';
import { stopTestNixie } from './stop-test-nixie.ts';

async function setupTest() {
  const started = await startNotifiedNixie();
  const tablet = await signInDevice(started.nixie, 'kitchen tablet');

  return {
    nixie: started.nixie,
    check: () => started.nixie.devices.sessions.check(tablet.token, { for: 'call' }),
  };
}

test('it finishes cleanup after the test already stopped the host', async () => {
  const ctx = await setupTest();

  await ctx.nixie.stop({ graceMs: 0 });

  await stopTestNixie(ctx.nixie);

  const session = await ctx.check();

  expect(session).toStrictEqual({ kind: 'stopped' });
});

test('it stops the host and reports a failed journey shutdown', async () => {
  const ctx = await setupTest();

  const failure = new Error('listener failed to close');

  const result = await toSettledResult(stopTestNixie(ctx.nixie, () => Promise.reject(failure)));
  const session = await ctx.check();

  expect({ result, session }).toStrictEqual({
    result: { status: 'rejected', reason: failure },
    session: { kind: 'stopped' },
  });
});
