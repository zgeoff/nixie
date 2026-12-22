import { expect, test } from 'bun:test';
import type { ExecStream, Sandbox, SandboxAdapter, StreamExit } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startModelSandboxes } from './start-model-sandboxes.ts';

function setupTest() {
  const clock = createFakeClock();
  const failures: ModelSandboxFailure[] = [];
  const destroyed: string[] = [];
  const created: string[] = [];

  const runtime: {
    stop: 'settles' | 'never' | 'rejects';
    isDestroyRefused: boolean;
    memoryKills: number;
  } = {
    stop: 'settles',
    isDestroyRefused: false,
    memoryKills: 0,
  };

  // what each create or copy waits for before it goes on, as a stuck runtime's would
  const waits: { create: Promise<void> | null; copyIn: Promise<void> | null } = {
    create: null,
    copyIn: null,
  };

  // the sandboxes that a copy of the guest's script began in
  const copied: string[] = [];

  // the sandbox calls a guest start makes, in order
  const steps: string[] = [];

  // how long each destroy takes on the test's clock, as a slow runtime's would, and the sandboxes
  // whose destroy has finished
  const slowness = { destroyMs: 0 };
  const finished: string[] = [];

  const exit: StreamExit = {
    code: 0,
    signal: null,
    stderr: { bytes: new Uint8Array(), totalBytes: 0, isCut: false },
  };

  const stopGuest = (): Promise<StreamExit> => {
    if (runtime.stop === 'never') {
      return new Promise(() => {});
    }

    return runtime.stop === 'rejects'
      ? Promise.reject(new Error('the runtime lost the exec'))
      : Promise.resolve(exit);
  };

  const sandboxes: SandboxAdapter = {
    create: async (spec) => {
      const id = `sandbox-${String(created.length + 1)}`;

      created.push(id);

      await waits.create;

      const stream: ExecStream = {
        messages: new ReadableStream<Uint8Array<ArrayBuffer>>(),
        send: () => Promise.resolve(),
        exit: new Promise(() => {}),
        stop: stopGuest,
      };

      const sandbox: Sandbox = {
        id,
        spec,
        exec: () => Promise.reject(new Error('no exec here')),
        spawn: () => {
          steps.push('spawn');

          return Promise.resolve(stream);
        },
        copyIn: () => {
          copied.push(id);

          return waits.copyIn ?? Promise.resolve();
        },
        copyOut: () => Promise.resolve([]),
        readFilePaths: () => Promise.resolve([]),
        toolRoute: () => Promise.resolve({ url: 'http://127.0.0.1:8901' }),
        readMemoryKills: () => {
          steps.push('read kills');

          return Promise.resolve({ kind: 'count', kills: runtime.memoryKills });
        },
        destroy: async () => {
          destroyed.push(id);

          if (slowness.destroyMs > 0) {
            await clock.sleep(slowness.destroyMs);
          }

          if (runtime.isDestroyRefused) {
            throw new Error('the runtime refused the destroy');
          }

          finished.push(id);
        },
      };

      return sandbox;
    },
    removeOwned: () => Promise.resolve(0),
    checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
  };

  const models = startModelSandboxes({
    sandboxes,
    image: 'nixie-guest',
    guestScript: new Uint8Array(),
    clock,
    idleMs: 60_000,
    onFailure: (failure) => {
      failures.push(failure);
    },
  });

  return {
    clock,
    runtime,
    slowness,
    waits,
    models,
    failures,
    destroyed,
    finished,
    created,
    copied,
    steps,
  };
}

test('it reports a destroy that fails at idle, and keeps serving', async () => {
  const ctx = setupTest();

  const guest = await ctx.models.startGuest('session-garden');

  ctx.runtime.isDestroyRefused = true;

  await guest.stop();

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.failures).toStrictEqual([
      { sessionID: 'session-garden', action: 'destroy', error: expect.any(Error) },
    ]);
  });

  const next = await ctx.models.startGuest('session-garden');

  expect({ next: typeof next.stop, created: ctx.created }).toStrictEqual({
    next: 'function',
    created: ['sandbox-1', 'sandbox-2'],
  });
});

test('it reports a guest stop that never settles, and lets the sandbox idle out', async () => {
  const ctx = setupTest();

  const guest = await ctx.models.startGuest('session-garden');

  ctx.runtime.stop = 'never';

  const stopping = guest.stop();

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(15_000);

  await stopping;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect({ failures: ctx.failures, destroyed: ctx.destroyed }).toStrictEqual({
      failures: [{ sessionID: 'session-garden', action: 'stop', error: expect.any(Error) }],
      destroyed: ['sandbox-1'],
    });
  });
});

test('it reports a guest stop that fails, and lets the sandbox idle out', async () => {
  const ctx = setupTest();

  const guest = await ctx.models.startGuest('session-garden');

  ctx.runtime.stop = 'rejects';

  await guest.stop();

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect({ failures: ctx.failures, destroyed: ctx.destroyed }).toStrictEqual({
      failures: [{ sessionID: 'session-garden', action: 'stop', error: expect.any(Error) }],
      destroyed: ['sandbox-1'],
    });
  });
});

test('it refuses a guest once the sandboxes are stopped, and creates no sandbox', async () => {
  const ctx = setupTest();

  await ctx.models.stop();

  await expect(ctx.models.startGuest('session-garden')).rejects.toThrow(
    'the model sandboxes are stopped',
  );

  expect(ctx.created).toStrictEqual([]);
});

test('it waits, when stopped, for the destroy of a sandbox that idled out before the stop', async () => {
  const ctx = setupTest();

  const guest = await ctx.models.startGuest('session-garden');

  await guest.stop();

  ctx.slowness.destroyMs = 30_000;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.destroyed).toStrictEqual(['sandbox-1']);
  });

  const state: { finishedAtStop: string[] | null } = { finishedAtStop: null };

  const stopping = (async () => {
    await ctx.models.stop();

    state.finishedAtStop = [...ctx.finished];
  })();

  await runClockUntil(ctx.clock, () => state.finishedAtStop !== null, {
    stepMs: 10_000,
    maxMs: 120_000,
  });

  await stopping;

  expect(state.finishedAtStop).toStrictEqual(['sandbox-1']);
});

test("it hands each guest the sandbox's memory limit, the kill count read before the guest started, and the reader", async () => {
  const ctx = setupTest();

  ctx.runtime.memoryKills = 4;

  const guest = await ctx.models.startGuest('session-garden');

  ctx.runtime.memoryKills = 5;

  const before = await guest.memory?.killsBefore;
  const after = await guest.memory?.readKills(new AbortController().signal);

  expect({ steps: ctx.steps, limitMiB: guest.memory?.limitMiB, before, after }).toStrictEqual({
    steps: ['read kills', 'spawn', 'read kills'],
    limitMiB: 512,
    before: { kind: 'count', kills: 4 },
    after: { kind: 'count', kills: 5 },
  });
});

test.each([{ step: 'create' }, { step: 'copyIn' }] as const)(
  'it fails a start whose $step never ends after 120 s, gives the next start a new sandbox, and destroys the late one',
  async (row) => {
    const ctx = setupTest();
    const stuck = Promise.withResolvers<void>();

    ctx.waits[row.step] = stuck.promise;

    const starting = ctx.models.startGuest('session-garden');

    await waitFor(() => {
      expect(ctx.clock.countPending()).toBe(1);
    });

    ctx.clock.advance(119_999);

    const pendingEarly = ctx.clock.countPending();

    ctx.clock.advance(1);

    const [failed] = await Promise.allSettled([starting]);

    ctx.waits[row.step] = null;

    await ctx.models.startGuest('session-garden');

    stuck.resolve();

    await waitFor(() => {
      expect(ctx.finished).toContain('sandbox-1');
    });

    expect({
      pendingEarly,
      failed,
      created: ctx.created,
      failures: ctx.failures,
      isNextKept: !ctx.finished.includes('sandbox-2'),
    }).toStrictEqual({
      pendingEarly: 1,
      failed: {
        status: 'rejected',
        reason: expect.objectContaining({
          message: 'the model sandbox was not ready within 120000 ms',
        }),
      },
      created: ['sandbox-1', 'sandbox-2'],
      failures: [],
      isNextKept: true,
    });
  },
);

test('it copies nothing into a sandbox that arrives after the limit, and destroys it once', async () => {
  const ctx = setupTest();
  const stuck = Promise.withResolvers<void>();

  ctx.waits.create = stuck.promise;

  const starting = ctx.models.startGuest('session-garden');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(120_000);

  await Promise.allSettled([starting]);

  stuck.resolve();

  await waitFor(() => {
    expect(ctx.finished).toStrictEqual(['sandbox-1']);
  });

  expect({ copied: ctx.copied, destroyed: ctx.destroyed }).toStrictEqual({
    copied: [],
    destroyed: ['sandbox-1'],
  });
});

test('it reports a late sandbox whose destroy fails', async () => {
  const ctx = setupTest();
  const stuck = Promise.withResolvers<void>();

  ctx.waits.create = stuck.promise;
  ctx.runtime.isDestroyRefused = true;

  const starting = ctx.models.startGuest('session-garden');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(120_000);

  await Promise.allSettled([starting]);

  stuck.resolve();

  await waitFor(() => {
    expect(ctx.failures).toStrictEqual([
      { sessionID: 'session-garden', action: 'destroy', error: expect.any(Error) },
    ]);
  });
});

test('it stops without waiting for a create that outlived its limit', async () => {
  const ctx = setupTest();

  ctx.waits.create = new Promise(() => {});

  const starting = ctx.models.startGuest('session-garden');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(120_000);

  await Promise.allSettled([starting]);

  await expect(ctx.models.stop()).resolves.toBeUndefined();
});
