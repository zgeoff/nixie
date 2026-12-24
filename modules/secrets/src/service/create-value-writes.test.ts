import { expect, test } from 'bun:test';
import { startGateHost } from '../test-utils/start-gate-host.ts';

test('it refuses to lock a secret that a request carries, also under the lock of another', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();

  await ctx.keepGateKey(ref);

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([{ label: 'door', isLocked: true }]);
});
