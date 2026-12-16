import { expect, test } from 'bun:test';
import type { ExecStream, Sandbox, SandboxAdapter, StreamExit } from '@heynixie/sandbox';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startModelSandboxes } from './start-model-sandboxes.ts';

async function setupTest() {
  const clock = createFakeClock();
  const failures: ModelSandboxFailure[] = [];
  const destroyed: string[] = [];
  const created: string[] = [];

  const runtime: { stop: 'settles' | 'never' | 'rejects'; isDestroyRefused: boolean } = {
    stop: 'settles',
    isDestroyRefused: false,
  };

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
    create: (spec) => {
      const id = `sandbox-${String(created.length + 1)}`;

      created.push(id);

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
        spawn: () => Promise.resolve(stream),
        copyIn: () => Promise.resolve(),
        copyOut: () => Promise.resolve([]),
        readFilePaths: () => Promise.resolve([]),
        toolRoute: () => Promise.resolve({ url: 'http://127.0.0.1:8901' }),
        readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
        destroy: () => {
          destroyed.push(id);

          return runtime.isDestroyRefused
            ? Promise.reject(new Error('the runtime refused the destroy'))
            : Promise.resolve();
        },
      };

      return Promise.resolve(sandbox);
    },
    removeOwned: () => Promise.resolve(0),
    checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
  };

  const models = await startModelSandboxes({
    sandboxes,
    image: 'nixie-guest',
    guestScript: new Uint8Array(),
    clock,
    idleMs: 60_000,
    onFailure: (failure) => {
      failures.push(failure);
    },
  });

  return { clock, runtime, models, failures, destroyed, created };
}

test('it reports a destroy that fails at idle, and keeps serving', async () => {
  const ctx = await setupTest();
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
  const ctx = await setupTest();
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
  const ctx = await setupTest();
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
  const ctx = await setupTest();

  await ctx.models.stop();

  expect(ctx.models.startGuest('session-garden')).rejects.toThrow(
    'the model sandboxes are stopped',
  );

  expect(ctx.created).toStrictEqual([]);
});
