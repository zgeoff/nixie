import { expect, test } from 'bun:test';
import { startGateHost } from '../test-utils/start-gate-host.ts';

test('it refuses to lock a secret that a request carries, also under the lock of another', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();

  await ctx.keepGateKey(ref);

  const kept = await ctx.readKept();

  expect(kept).toMatchObject([{ label: 'door', isLocked: true }]);
});

test('it refuses to lock a value that nixie makes for a request', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();

  await ctx.keepGateKey(ref, 'shed.make-gate-key');

  const kept = await ctx.readKept();

  expect(kept.map((secret) => secret.label)).toStrictEqual(['door']);
});

test('it refuses to let a request carry a secret that is locked, and leaves its sites', async () => {
  const ctx = await startGateHost();
  const ref = await ctx.lockDoor();
  const sent = await ctx.sendDoor(ref);
  const kept = await ctx.readKept();

  expect({ sent: sent.kind, kept }).toStrictEqual({
    sent: 'failed',
    kept: [
      {
        label: 'door',
        isLocked: true,
        sites: { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } },
      },
    ],
  });
});
