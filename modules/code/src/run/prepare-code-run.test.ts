import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import type { Clock } from '@heynixie/kernel';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { ExecResult } from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxFailure } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { RuntimeMoment } from '@heynixie/sandboxes/test-utils';
import { threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import { code } from '../code.ts';
import { CODE_RUN_SANDBOX_LIMITS } from '../constants.ts';
import type { CodeFailure, CodeStep } from '../types.ts';
import type { FileEntry } from './collect-file-entries.ts';
import type { CodeRunPlan } from './prepare-code-run.ts';
import { prepareCodeRun } from './prepare-code-run.ts';

async function setupTest() {
  const fake = createFakeRuntime();

  // Each step the runtime reached, in order, and the step a test makes hang or fail.
  const calls: RuntimeMoment[] = [];
  const steps: Partial<Record<RuntimeMoment, () => Promise<void>>> = {};

  fake.at = (moment) => {
    calls.push(moment);

    return steps[moment]?.() ?? Promise.resolve();
  };

  const host = new AbortController();

  const sandboxFailures: SandboxFailure[] = [];
  const runFailures: CodeFailure[] = [];

  // Runs as the call asks for its sandbox, once the call's own limit has started.
  const beforeOpen: { run: () => void } = { run: () => {} };

  // The size each input's facts report, by file ID, and each file whose bytes were read. A test
  // fills the sizes, so a file can report more bytes than the test ever holds.
  const sizes = new Map<string, number>();

  const bytesRead: string[] = [];

  // The text of each skill that a program may read, by its name.
  const skills = new Map<string, string>();

  const filesStandIn: CodeRunPlan['files'] = {
    readInfo: (_context, fileID) => {
      const bytes = sizes.get(fileID);

      const info =
        bytes === undefined
          ? null
          : { id: fileID, name: `${fileID}.csv`, mediaType: 'text/csv', bytes, durationMs: null };

      return Promise.resolve(info);
    },
    readBytes: (_context, fileID) => {
      bytesRead.push(fileID);

      return Promise.resolve({
        kind: 'read',
        file: {
          id: fileID,
          name: `${fileID}.csv`,
          mediaType: 'text/csv',
          bytes: 1,
          durationMs: null,
        },
        bytes: new Uint8Array(1),
      });
    },
    stage: () => Promise.reject(new Error('the test stages no file')),
  };

  // A feature that opens sandboxes of the code run's kind with one slot, which the code feature
  // lists only when it has an image.
  const kit = defineFeature<object>()({
    name: 'probe',
    subjects: {},
    migrations: [],
    uses: {
      runs: sandboxes.disposable({
        name: 'run',
        image: 'test',
        limits: CODE_RUN_SANDBOX_LIMITS,
        slots: 1,
        whenFull: 'refuse',
      }),
    },
  });

  // The running host's clock, which the sandboxes service also waits on.
  const clock: Clock = {
    now: () => store.clock.now(),
    sleep: (durationMs, signal) => store.clock.sleep(durationMs, signal),
  };

  const coding = code({
    image: null,
    clock,
    threadID: 'conversation',
    onFailure: () => {},
  });

  const store = await startTestHost({
    features: [coding.feature, kit.feature({ operations: {} })],
    services: [
      files.create({
        storage: createOutsideStorage().storage,
        userID: 'user',
        threadType: 'threads.thread',
        scrubBytes: (bytes) => bytes,
        uploads: [],
      }),
      sandboxes.create({
        runtime: fake.runtime,
        onFailure: (failure) => {
          sandboxFailures.push(failure);
        },
      }),
      threads.create({
        actorID: 'assistant',
        userID: 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 4, tells: 'conversation' },
        giveFiles: () => Promise.resolve(null),
      }),
    ],
  });

  const plan: CodeRunPlan = {
    runs: {
      open: (options) => {
        beforeOpen.run();

        return kit.uses.runs.open(options);
      },
    },
    clock,
    files: filesStandIn,
    ports: {
      readSkill: (_wired, _action, name) => {
        const text = skills.get(name);

        const skill =
          text === undefined ? null : { subject: null, files: new Map([['SKILL.md', text]]) };

        return Promise.resolve(skill);
      },
    },
    onFailure: (failure) => {
      runFailures.push(failure);
    },
  };

  return {
    fake,
    steps,
    sizes,
    skills,
    bytesRead,
    calls,
    sandboxFailures,
    runFailures,
    beforeOpen,
    advance: (durationMs: number) => {
      store.clock.advance(durationMs);
    },
    stopHost: () => {
      host.abort();
    },
    run: (inputs: readonly FileEntry[] = [], program = 'true', names: readonly string[] = []) =>
      prepareCodeRun(
        plan,
        { language: 'bash', program, files: [...inputs], skills: names },
        {
          action: {
            actor: { id: 'assistant', label: 'Assistant' },
            cause: [],
            onlyUses: [],
            mayUse: () => false,
          },
          signal: host.signal,
          read: (work) => store.read(coding.feature, work),
        },
      ),
  };
}

test('it answers with the call-time error at 120 s when the create never answers, and the sandboxes service reports the create once its own limit ends', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.withResolvers<void>().promise;

  // The note that the service writes first takes time, so its limit ends after the call's.
  ctx.beforeOpen.run = () => {
    ctx.advance(5);
  };

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create']);
  });

  ctx.advance(119_995);

  const result = await running;

  const reportedAtCallLimit = [...ctx.sandboxFailures];

  ctx.advance(5);

  await waitFor(() => {
    expect(ctx.sandboxFailures).toHaveLength(1);
  });

  expect({
    result,
    reportedAtCallLimit,
    sandboxFailures: ctx.sandboxFailures,
    runFailures: ctx.runFailures,
  }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'The code run took more than 120 s, so nixie stopped it.',
    },
    reportedAtCallLimit: [],
    sandboxFailures: [
      {
        sandboxID: expect.any(String),
        doing: 'create',
        kind: 'probe.run',
        error: new Error('the sandbox runtime did not answer in time'),
      },
    ],
    runFailures: [],
  });
});

test('it runs a new call once a call whose create never answered passes its limit', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.withResolvers<void>().promise;

  const stalled = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create']);
  });

  ctx.advance(120_000);

  await stalled;

  delete ctx.steps.create;

  const result = await ctx.run();

  expect(result).toStrictEqual({
    kind: 'ran',
    exitCode: 0,
    signal: null,
    stdout: { text: '', bytes: 0, isCut: false },
    stderr: { text: '', bytes: 0, isCut: false },
    limit: null,
    filesLeftOut: 0,
    seconds: 0,
    staged: [],
    inputs: [],
  });
});

test('it destroys a sandbox whose create answers after the call limit, and frees the slot then', async () => {
  const ctx = await setupTest();

  const creating = Promise.withResolvers<void>();

  ctx.steps.create = () => creating.promise;

  const late = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create']);
  });

  ctx.advance(120_000);

  await late;

  creating.resolve();

  await waitFor(() => {
    expect(ctx.calls).toContain('destroyed');
  });

  const next = await ctx.run();

  expect({ calls: ctx.calls.slice(0, 4), next: next.kind }).toStrictEqual({
    calls: ['create', 'created', 'destroy', 'destroyed'],
    next: 'ran',
  });
});

test('it answers with the call-time error at 120 s when copy out hangs, and destroys the sandbox', async () => {
  const ctx = await setupTest();

  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  const listing = new TextEncoder().encode('4 beet.txt\0');

  ctx.fake.exec = (command) =>
    Promise.resolve({
      code: 0,
      signal: null,
      stdout: command.argv[0] === 'find' ? { bytes: listing, totalBytes: 12, isCut: false } : empty,
      stderr: empty,
      durationMs: 0,
    });

  ctx.steps['copy-out'] = () => Promise.withResolvers<never>().promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('copy-out');
  });

  ctx.advance(120_000);

  const result = await running;

  await waitFor(() => {
    expect(ctx.calls).toContain('destroyed');
  });

  expect({ result, calls: ctx.calls.slice(-2), runFailures: ctx.runFailures }).toStrictEqual({
    result: { kind: 'refused', message: 'The code run took more than 120 s, so nixie stopped it.' },
    calls: ['destroy', 'destroyed'],
    runFailures: [{ sandboxID: expect.any(String), step: 'copy-out', code: 'CALL_TIME_LIMIT' }],
  });
});

test('it keeps the output of a program that ended in time when the destroy outlives the call limit', async () => {
  const ctx = await setupTest();

  ctx.fake.exec = (command) => {
    const text = command.argv[0] === 'find' ? '' : 'kale 4';

    const printed = new TextEncoder().encode(text);

    return Promise.resolve({
      code: 0,
      signal: null,
      stdout: { bytes: printed, totalBytes: printed.byteLength, isCut: false },
      stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
      durationMs: 0,
    });
  };

  ctx.steps.created = () => {
    ctx.advance(110_000);

    return Promise.resolve();
  };

  ctx.steps.destroy = () => Promise.withResolvers<never>().promise;

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toContain('destroy');
  });

  ctx.advance(60_000);

  const result = await running;

  expect({ result, runFailures: ctx.runFailures }).toMatchObject({
    result: { kind: 'ran', stdout: { text: 'kale 4' } },
    runFailures: [],
  });
});

test('it answers with the output of the program 60 s after a destroy that never answers, and no sooner', async () => {
  const ctx = await setupTest();

  ctx.fake.exec = (command) => {
    const text = command.argv[0] === 'find' ? '' : 'kale 4';

    const printed = new TextEncoder().encode(text);

    return Promise.resolve({
      code: 0,
      signal: null,
      stdout: { bytes: printed, totalBytes: printed.byteLength, isCut: false },
      stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
      durationMs: 0,
    });
  };

  ctx.steps.destroy = () => new Promise<void>(() => {});

  const answers: string[] = [];

  const running = (async () => {
    const result = await ctx.run();

    answers.push(result.kind);

    return result;
  })();

  await waitFor(() => {
    expect(ctx.calls).toContain('destroy');
  });

  ctx.advance(59_999);

  // Lets each step that the clock woke go on, so an answer that came too soon would show here.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const answersBefore = [...answers];

  ctx.advance(1);

  const result = await running;

  expect({ answersBefore, result }).toMatchObject({
    answersBefore: [],
    result: { kind: 'ran', stdout: { text: 'kale 4' } },
  });
});

test('it holds the slot of a sandbox whose destroy failed, and frees it when a retry 60 s later succeeds', async () => {
  const ctx = await setupTest();

  ctx.steps.destroy = () => Promise.reject(new Error('the runtime refused the destroy'));

  await ctx.run();

  const whileHeld = await ctx.run();

  delete ctx.steps.destroy;
  ctx.advance(60_000);

  await waitFor(() => {
    expect(ctx.calls).toContain('destroyed');
  });

  const afterRetry = await ctx.run();

  expect({ whileHeld, afterRetry: afterRetry.kind }).toStrictEqual({
    whileHeld: {
      kind: 'refused',
      message:
        '2 code runs are in progress, which is the most at once. Call again when one has returned.',
    },
    afterRetry: 'ran',
  });
});

test('it refuses with the start error when the create fails, and the next call starts a new sandbox', async () => {
  const ctx = await setupTest();

  ctx.steps.create = () => Promise.reject(new Error('the runtime is full'));

  const failed = await ctx.run();

  delete ctx.steps.create;

  const next = await ctx.run();

  expect({
    failed,
    next: next.kind,
    created: ctx.calls.filter((call) => call === 'created'),
  }).toStrictEqual({
    failed: {
      kind: 'refused',
      message: 'nixie could not start the code sandbox. A second call starts a new one.',
    },
    next: 'ran',
    created: ['created'],
  });
});

test('it reports the copy in when the sandbox is gone before its files are in', async () => {
  const ctx = await setupTest();

  ctx.steps.created = () => {
    ctx.fake.held.clear();

    return Promise.resolve();
  };

  await ctx.run();

  expect(ctx.runFailures).toStrictEqual([
    { sandboxID: expect.any(String), step: 'copy-in', code: 'Error' },
  ]);
});

test.each<{ step: CodeStep; program: string; thrown: unknown; code: string }>([
  {
    step: 'set-up',
    program: 'sh',
    thrown: Object.assign(new Error('the guest went away'), { code: 'ECONNRESET' }),
    code: 'ECONNRESET',
  },
  { step: 'run', program: 'setpriv', thrown: new TypeError('the guest left'), code: 'TypeError' },
  { step: 'copy-out', program: 'find', thrown: 'the guest went away', code: 'UNKNOWN' },
])(
  'it returns the run error, reports $step and $code, and destroys the sandbox when $program throws',
  async (row) => {
    const ctx = await setupTest();

    const runCommand = ctx.fake.exec;

    ctx.fake.exec = async (command, held, signal) => {
      if (command.argv[0] === row.program) {
        throw row.thrown;
      }

      const result = await runCommand(command, held, signal);

      return result;
    };

    const result = await ctx.run();

    expect({ result, calls: ctx.calls.slice(-2), runFailures: ctx.runFailures }).toStrictEqual({
      result: {
        kind: 'refused',
        message:
          'nixie could not finish the code run in its sandbox. A second call starts a new one.',
      },
      calls: ['destroy', 'destroyed'],
      runFailures: [{ sandboxID: expect.any(String), step: row.step, code: row.code }],
    });
  },
);

test('it reports the exit code of a set-up that fails', async () => {
  const ctx = await setupTest();

  const runCommand = ctx.fake.exec;

  ctx.fake.exec = async (command, held, signal) => {
    const result = await runCommand(command, held, signal);

    return command.argv[0] === 'sh' ? { ...result, code: 126 } : result;
  };

  await ctx.run();

  expect(ctx.runFailures).toStrictEqual([
    { sandboxID: expect.any(String), step: 'set-up', code: 'EXIT_126' },
  ]);
});

test('it runs nothing, and destroys the sandbox, when the host stops during the create', async () => {
  const ctx = await setupTest();

  const creating = Promise.withResolvers<void>();
  const programs: string[] = [];

  ctx.steps.create = () => creating.promise;

  ctx.fake.exec = (command) => {
    programs.push(command.argv.join(' '));

    return Promise.reject(new Error('the test runs no program'));
  };

  const running = ctx.run();

  await waitFor(() => {
    expect(ctx.calls).toStrictEqual(['create']);
  });

  ctx.stopHost();
  creating.resolve();

  const result = await running;

  await waitFor(() => {
    expect(ctx.calls).toContain('destroyed');
  });

  expect({ result, calls: ctx.calls, programs }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'nixie stopped before the code run ended, so it kept nothing from it.',
    },
    calls: ['create', 'created', 'destroy', 'destroyed'],
    programs: [],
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

test('it destroys the sandbox at once, and answers stopped, when the host stops during the program', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<void>();
  const destroyed = Promise.withResolvers<never>();

  ctx.fake.exec = (command) => {
    if (command.argv[0] !== 'setpriv') {
      return Promise.resolve({
        code: 0,
        signal: null,
        stdout: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
        stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
        durationMs: 0,
      });
    }

    started.resolve();

    return destroyed.promise;
  };

  ctx.steps.destroy = () => {
    destroyed.reject(new Error('the sandbox is gone'));

    return Promise.resolve();
  };

  const running = ctx.run();

  await started.promise;

  ctx.stopHost();

  const result = await running;

  expect({ result, calls: ctx.calls.slice(-2), runFailures: ctx.runFailures }).toStrictEqual({
    result: {
      kind: 'refused',
      message: 'nixie stopped before the code run ended, so it kept nothing from it.',
    },
    calls: ['destroy', 'destroyed'],
    runFailures: [],
  });
});

test('it answers with the run error, not stopped, when a step fails after the wall time stopped the program', async () => {
  const ctx = await setupTest();

  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  const listing = new TextEncoder().encode('4 beet.txt\0');

  const started = Promise.withResolvers<void>();

  ctx.fake.exec = (command, _files, signal) => {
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

    started.resolve();

    const stopped = Promise.withResolvers<ExecResult>();

    signal?.addEventListener('abort', () => {
      stopped.resolve({ ...exit, code: null, signal: 'SIGTERM' });
    });

    return stopped.promise;
  };

  ctx.steps['copy-out'] = () => Promise.reject(new Error('the guest went away'));

  const running = ctx.run();

  await started.promise;

  ctx.advance(60_000);

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'refused',
    message: 'nixie could not finish the code run in its sandbox. A second call starts a new one.',
  });
});

test('it refuses inputs whose facts come to more than 64 MiB before it reads any of their bytes', async () => {
  const ctx = await setupTest();

  ctx.sizes.set('fle_oats', 33 * 1024 * 1024);
  ctx.sizes.set('fle_rye', 33 * 1024 * 1024);
  ctx.sizes.set('fle_spelt', 33 * 1024 * 1024);

  const result = await ctx.run([
    { path: 'oats.csv', fileID: 'fle_oats' },
    { path: 'rye.csv', fileID: 'fle_rye' },
    { path: 'spelt.csv', fileID: 'fle_spelt' },
  ]);

  expect(result).toStrictEqual({
    kind: 'refused',
    message:
      'The inputs come to 99.0 MiB, past the limit of 64.0 MiB. Pass fewer or smaller files.',
  });

  expect(ctx.bytesRead).toStrictEqual([]);
});

test('it refuses an input the caller may not open before it reads the bytes of any input', async () => {
  const ctx = await setupTest();

  ctx.sizes.set('fle_oats', 40);

  const result = await ctx.run([
    { path: 'oats.csv', fileID: 'fle_oats' },
    { path: 'rye.csv', fileID: 'fle_rye' },
  ]);

  expect(result).toStrictEqual({
    kind: 'refused',
    message: 'No file fle_rye is open to this conversation or task. It may have been forgotten.',
  });

  expect(ctx.bytesRead).toStrictEqual([]);
});

test('it counts the skills toward the 64 MiB of the inputs', async () => {
  const ctx = await setupTest();

  ctx.sizes.set('fle_oats', 64 * 1024 * 1024 - 10);
  ctx.skills.set('pruning', 'Cut above a bud.');

  const result = await ctx.run([{ path: 'oats.csv', fileID: 'fle_oats' }], 'true', ['pruning']);

  expect({ result, bytesRead: ctx.bytesRead, calls: ctx.calls }).toStrictEqual({
    result: {
      kind: 'refused',
      message:
        'The inputs come to 64.0 MiB, past the limit of 64.0 MiB. Pass fewer or smaller files.',
    },
    bytesRead: [],
    calls: [],
  });
});
