import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { ExecResult, SandboxSpec } from '@heynixie/sandbox';
import type { StubSandboxSteps } from '@heynixie/sandbox/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { code } from '../code.ts';
import { makeCodeRunSlots } from './make-code-run-slots.ts';
import { prepareCodeRun } from './prepare-code-run.ts';

async function setupTest() {
  const clock = createFakeClock();
  const steps: { -readonly [Step in keyof StubSandboxSteps]: StubSandboxSteps[Step] } = {};
  const stub = buildStubSandboxes(steps);
  const slots = makeCodeRunSlots(1);

  const host = new AbortController();

  const plan = {
    sandboxes: stub.adapter,
    image: 'test',
    clock,
    slots,

    // No call reads or writes a file, so a use that no host installed, which throws when called.
    files: files.use(),
  };

  const feature = code({
    ...plan,
    deliver: () => Promise.reject(new Error('the test sends no file')),
  });

  const store = await startTestHost({
    features: [feature],
    services: [
      files.create({
        storage: createOutsideStorage().storage,
        userID: 'user',
        threadType: 'agent.thread',
        uploads: [],
      }),
    ],
  });

  return {
    clock,
    steps,
    calls: stub.calls,
    stopHost: () => {
      host.abort();
    },
    run: () =>
      prepareCodeRun(
        plan,
        { language: 'bash', program: 'true' },
        {
          action: { actor: { id: 'assistant', label: 'Assistant' }, cause: [] },
          signal: host.signal,
          read: (work) => store.read(feature, work),
        },
      ),
    isSlotFree: () => {
      const isFree = slots.take();

      if (isFree) {
        slots.release();
      }

      return isFree;
    },
  };
}

test('it answers with the call-time error at 120 s when the create never answers', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.withResolvers<void>().promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.clock.advance(120_000);

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'refused',
    message: 'The code run took more than 120 s, so nixie stopped it.',
  });
});

test('it holds the slot of a call whose create never answers until its cleanup ends', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.withResolvers<void>().promise;

  const stalled = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.clock.advance(120_000);

  await stalled;

  ctx.clock.advance(599_000);

  const result = await ctx.run();

  expect(result).toStrictEqual({
    kind: 'refused',
    message:
      '2 code runs are in progress, which is the most at once. Call again when one has returned.',
  });
});

test('it runs a new call once the cleanup of a create that never answered ends', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.withResolvers<void>().promise;

  const stalled = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.clock.advance(120_000);

  await stalled;
  await runClockUntil(ctx.clock, ctx.isSlotFree, { maxMs: 600_000 });

  delete ctx.steps.create;

  const result = await ctx.run();

  expect(result).toStrictEqual({
    kind: 'ran',
    inputs: [],
    exitCode: 0,
    signal: null,
    stdout: '',
    stderr: '',
    limit: null,
    staged: [],
  });
});

test('it destroys a sandbox whose create answers after the call limit, and frees the slot then', async () => {
  const ctx = await setupTest();

  const creating = Promise.withResolvers<void>();

  ctx.steps.create = () => creating.promise;

  const late = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.clock.advance(120_000);

  await late;

  creating.resolve();

  await waitFor(() => {
    expect(ctx.calls).toContain('destroyed stub-1');
  });

  expect({ calls: ctx.calls, isSlotFree: ctx.isSlotFree() }).toStrictEqual({
    calls: ['create stub-1', 'created stub-1', 'destroy stub-1', 'destroyed stub-1'],
    isSlotFree: true,
  });
});

test('it answers with the call-time error at 120 s when copy out hangs, and destroys the sandbox', async () => {
  const ctx = await setupTest();

  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  const listing = new TextEncoder().encode('4 beet.txt\0');

  ctx.steps.exec = (command) =>
    Promise.resolve({
      code: 0,
      signal: null,
      stdout: command.argv[0] === 'find' ? { bytes: listing, totalBytes: 12, isCut: false } : empty,
      stderr: empty,
      durationMs: 0,
    });

  ctx.steps.copyOut = () => Promise.withResolvers<never>().promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('copy-out stub-1');
  });

  ctx.clock.advance(120_000);

  const result = await running;

  await waitFor(() => {
    expect(ctx.isSlotFree()).toBeTrue();
  });

  expect({ result, calls: ctx.calls.slice(-2) }).toStrictEqual({
    result: { kind: 'refused', message: 'The code run took more than 120 s, so nixie stopped it.' },
    calls: ['destroy stub-1', 'destroyed stub-1'],
  });
});

test('it answers after one 60 s destroy attempt when the destroy hangs, and keeps the slot', async () => {
  const ctx = await setupTest();

  ctx.steps.destroy = () => Promise.withResolvers<void>().promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('destroy stub-1');
  });

  ctx.clock.advance(60_000);

  const result = await running;

  expect({ kind: result.kind, isSlotFree: ctx.isSlotFree() }).toStrictEqual({
    kind: 'ran',
    isSlotFree: false,
  });
});

test('it retries a failed destroy every 60 s, and frees the slot when one succeeds', async () => {
  const ctx = await setupTest();

  ctx.steps.destroy = () => Promise.reject(new Error('the runtime refused the destroy'));

  await ctx.run();

  delete ctx.steps.destroy;

  await runClockUntil(ctx.clock, ctx.isSlotFree, { maxMs: 60_000 });

  expect(ctx.calls.filter((call) => call.startsWith('destroy'))).toStrictEqual([
    'destroy stub-1',
    'destroy stub-1',
    'destroyed stub-1',
  ]);
});

test('it frees the slot when the cleanup ends, though every destroy fails', async () => {
  const ctx = await setupTest();

  ctx.steps.destroy = () => Promise.reject(new Error('the runtime refused the destroy'));

  await ctx.run();

  await runClockUntil(ctx.clock, ctx.isSlotFree, { maxMs: 720_000 });

  expect(ctx.clock.now()).toBeLessThanOrEqual(720_000);
});

test('it refuses with the start error when the create fails, and the next call starts a new sandbox', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.reject(new Error('the runtime is full'));

  const failed = await ctx.run();

  delete ctx.steps.create;

  const next = await ctx.run();

  expect({ failed, next: next.kind, calls: ctx.calls.slice(0, 3) }).toStrictEqual({
    failed: {
      kind: 'refused',
      message: 'nixie could not start the code sandbox. A second call starts a new one.',
    },
    next: 'ran',
    calls: ['create stub-1', 'create stub-2', 'created stub-2'],
  });
});

test('it returns the run error and destroys the sandbox when an exec throws', async () => {
  const ctx = await setupTest();

  ctx.steps.exec = () => Promise.reject(new Error('the guest went away'));

  const result = await ctx.run();

  expect({ result, calls: ctx.calls.slice(-2) }).toStrictEqual({
    result: {
      kind: 'refused',
      message:
        'nixie could not finish the code run in its sandbox. A second call starts a new one.',
    },
    calls: ['destroy stub-1', 'destroyed stub-1'],
  });
});

test('it runs nothing, and destroys the sandbox, when the host stops during the create', async () => {
  const ctx = await setupTest();

  const creating = Promise.withResolvers<void>();

  ctx.steps.create = () => creating.promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.stopHost();
  creating.resolve();

  const result = await running;

  expect({ result, calls: ctx.calls }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'nixie stopped before the code run ended, so it kept nothing from it.',
    },
    calls: ['create stub-1', 'created stub-1', 'destroy stub-1', 'destroyed stub-1'],
  });
});

test('it destroys a sandbox whose create answers only after the cleanup ended', async () => {
  const ctx = await setupTest();

  const creating = Promise.withResolvers<void>();

  ctx.steps.create = () => creating.promise;

  const late = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create stub-1']);
  });

  ctx.clock.advance(120_000);

  await late;
  await runClockUntil(ctx.clock, ctx.isSlotFree, { maxMs: 600_000 });

  creating.resolve();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual([
      'create stub-1',
      'created stub-1',
      'destroy stub-1',
      'destroyed stub-1',
    ]);
  });
});

test('it creates no sandbox when the host stopped before the call', async () => {
  const ctx = await setupTest();

  ctx.stopHost();

  const result = await ctx.run();

  expect({ result, calls: ctx.calls }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'nixie stopped before the code run ended, so it kept nothing from it.',
    },
    calls: [],
  });
});

test('it creates the sandbox from the code image with no tool route, the code owner and its size', async () => {
  const ctx = await setupTest();

  const specs: SandboxSpec[] = [];

  ctx.steps.create = (spec) => {
    specs.push(spec);

    return Promise.resolve();
  };

  await ctx.run();

  expect(specs).toStrictEqual([
    {
      image: 'test',
      owner: 'code-run',
      limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
      toolRoute: false,
    },
  ]);
});

test('it destroys the sandbox at once, and answers stopped, when the host stops during the program', async () => {
  const ctx = await setupTest();

  const destroyed = Promise.withResolvers<never>();

  ctx.steps.exec = (command) =>
    command.argv[0] === 'setpriv'
      ? destroyed.promise
      : Promise.resolve({
          code: 0,
          signal: null,
          stdout: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
          stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
          durationMs: 0,
        });

  ctx.steps.destroy = () => {
    destroyed.reject(new Error('the sandbox is gone'));

    return Promise.resolve();
  };

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('exec stub-1 setpriv');
  });

  ctx.stopHost();

  const result = await running;

  expect({ result, calls: ctx.calls.slice(-2) }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'nixie stopped before the code run ended, so it kept nothing from it.',
    },
    calls: ['destroy stub-1', 'destroyed stub-1'],
  });
});

test('it answers with the run error, not stopped, when a step fails after the wall time stopped the program', async () => {
  const ctx = await setupTest();

  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  const listing = new TextEncoder().encode('4 beet.txt\0');

  ctx.steps.exec = (command, signal) => {
    const exit: ExecResult = {
      code: 0,
      signal: null,
      stdout: command.argv[0] === 'find' ? { bytes: listing, totalBytes: 12, isCut: false } : empty,
      stderr: empty,
      durationMs: 0,
    };

    if (command.argv[0] !== 'setpriv') {
      return Promise.resolve(exit);
    }

    const stopped = Promise.withResolvers<ExecResult>();

    signal?.addEventListener('abort', () => {
      stopped.resolve({ ...exit, code: null, signal: 'SIGTERM' });
    });

    return stopped.promise;
  };

  ctx.steps.copyOut = () => Promise.reject(new Error('the guest went away'));

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('exec stub-1 setpriv');
  });

  ctx.clock.advance(60_000);

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'refused',
    message: 'nixie could not finish the code run in its sandbox. A second call starts a new one.',
  });
});
