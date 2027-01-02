import { expect, test } from 'bun:test';
import { seedHistory } from '@heynixie/events/test-utils';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { openTestKeyRing } from '../test-utils/open-test-key-ring.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';

async function setupTest() {
  const ports = createKernelPorts();

  const kernel = await startTestHost({ features: [], actors: [], ports });

  return {
    kernel,
    ports,
    create: (label: string) => kernel.host.writePorts((wired) => ports.createActor(wired, label)),
    retire: (id: string) => kernel.host.writePorts((wired) => ports.retireActor(wired, id)),
  };
}

test('it keeps an actor’s identity across a restart and starts without reach', async () => {
  const ctx = await setupTest();
  const actor = await ctx.create('Archivist');
  const restarted = await ctx.kernel.restart();

  const capability = restarted.host.capability({ ...actor, label: 'Other' }, []);

  expect({ actor: capability.actor, reach: capability.reach }).toStrictEqual({ actor, reach: [] });
});

test('it stops issued capabilities on retirement and remembers after a restart', async () => {
  const ctx = await setupTest();
  const actor = await ctx.create('Courier');

  const capability = ctx.kernel.host.capability(actor, ['kernel.status']);

  await ctx.retire(actor.id);
  await ctx.retire(actor.id);

  const result = await capability.act('kernel.status', {});
  const replacement = await ctx.create('Courier');
  const restarted = await ctx.kernel.restart();

  expect({
    result,
    stopped: capability.stopped.aborted,
    reused: actor.id === replacement.id,
  }).toStrictEqual({
    result: { kind: 'revoked', cause: { type: 'kernel.actor', id: actor.id } },
    stopped: true,
    reused: false,
  });

  expect(() => restarted.host.capability(actor, [])).toThrow(/retired/u);
});

test('it rolls back actor creation when registration fails', async () => {
  const ctx = await setupTest();
  const reader = await ctx.create('Reader');

  const rolledBack = ctx.kernel.host.writePorts(async (wired) => {
    await ctx.ports.createActor(wired, 'Temporary');

    throw new Error('registration failed');
  });

  await expect(rolledBack).rejects.toThrow('registration failed');

  const listed = await ctx.kernel.host
    .capability(reader, ['kernel.actors'])
    .act('kernel.actors', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [{ ...reader, state: 'active' }],
    sources: [],
  });
});

test('it refuses a retired installation binding on the next start', async () => {
  const ports = createKernelPorts();

  const kernel = await startTestHost({
    features: [],
    actors: [{ id: 'archivist', label: 'Archivist' }],
    ports,
  });

  await kernel.host.writePorts((wired) => ports.retireActor(wired, 'archivist'));

  await expect(kernel.restart()).rejects.toThrow(/archivist.*retired/u);
});

test('it lists an imported actor once, as retired, after replaying its stored events', async () => {
  const ctx = await setupTest();
  const reader = await ctx.create('Reader');

  const ids = createTestIDs();
  const writer = { keyRing: openTestKeyRing(), ids: { uuid: () => `import-${ids.uuid()}` } };

  await ctx.kernel.store.withWriteTransaction((tx) =>
    seedHistory(tx, writer, [
      {
        eventID: 'former-created',
        atMs: 1000,
        actorID: 'system/kernel',
        kind: 'kernel.actor-created',
        subject: { type: 'kernel.actor', id: 'former' },
        clear: { imported: true },
        content: { kind: 'present', payload: { label: 'Former' } },
      },
      {
        eventID: 'former-stopped',
        atMs: 1000,
        actorID: 'system/kernel',
        kind: 'kernel.cause-stopped',
        subject: { type: 'kernel.stop', id: 'stop-1' },
        clear: { cause: { type: 'kernel.actor', id: 'former' }, stoppedAtMs: 1000 },
        content: { kind: 'present', payload: {} },
      },
    ]),
  );

  const restarted = await ctx.kernel.restart();

  const listed = await restarted.host
    .capability(reader, ['kernel.actors'])
    .act('kernel.actors', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [
      { ...reader, state: 'active' },
      { id: 'former', label: 'Former', state: 'retired' },
    ],
  });
});

test('it can retire a just-created actor in the same write', async () => {
  const ctx = await setupTest();

  const result = await ctx.kernel.host.writePorts(async (wired) => {
    const actor = await ctx.ports.createActor(wired, 'Archivist');
    const retired = await ctx.ports.retireActor(wired, actor.id);

    return { actor, retired };
  });

  expect(result.retired).toBe('retired');
  expect(() => ctx.kernel.host.capability(result.actor, [])).toThrow(/retired/u);
});
