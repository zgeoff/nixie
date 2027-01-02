import { expect, test } from 'bun:test';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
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

test.each([
  { id: 'worker', role: undefined },
  { id: 'system/worker', role: undefined },
  { id: 'another', role: 'worker' },
  { id: 'another', role: 'lost' },
])('it refuses a conflicting old identity %j before workers start', async (entry) => {
  const started = startTestHost({
    features: [],
    actors: [{ id: 'worker', label: 'Worker' }],
    importActors: () => [
      {
        actor: { id: entry.id, label: 'Archived' },
        state: 'active',
        ...(entry.role === undefined ? {} : { role: entry.role }),
      },
    ],
  });

  await expect(started).rejects.toThrow(/"reason":"actors"/u);
});

test('it imports an old actor once and keeps its retirement through replay', async () => {
  const actor = { id: 'former', label: 'Former' };

  const kernel = await startTestHost({
    features: [],
    actors: [{ id: 'reader', label: 'Reader' }],
    importActors: () => [{ actor, state: 'retired' }],
  });

  const next = await kernel.restart();

  const list = await next.host
    .capability({ id: 'reader', label: 'Reader' }, ['kernel.actors'])
    .act('kernel.actors', {});

  expect(list.kind === 'done' && list.value.filter((entry) => entry.id === actor.id)).toStrictEqual(
    [{ ...actor, state: 'retired' }],
  );

  expect(() => next.host.capability(actor, [])).toThrow(/retired/u);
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
