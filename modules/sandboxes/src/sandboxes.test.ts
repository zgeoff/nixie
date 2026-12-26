import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { SANDBOX_KINDS } from './constants.ts';
import { sandboxes } from './sandboxes.ts';
import { readSandboxRows } from './state/read-sandbox-rows.ts';
import { createFakeRuntime, createPress, createStudio } from './test-utils/index.ts';
import type { RuntimeMoment } from './test-utils/index.ts';
import type { DisposableKind, OpenSandbox, SandboxFailure } from './types.ts';

async function setupTest(workers: 'running' | 'manual' = 'manual') {
  const fake = createFakeRuntime();
  const failures: SandboxFailure[] = [];

  // A test may swap in a reporter that fails.
  const reporter = {
    onFailure: (failure: SandboxFailure): void => {
      failures.push(failure);
    },
  };

  const settings = { image: 'studio:1', slots: 2, hasStudio: true };

  // The key each answer was called with, in order.
  const answered: (string | null)[] = [];

  // Never answers once it gets there, as a process that died does.
  const cut: { at: string | null; reached: PromiseWithResolvers<void> } = {
    at: null,
    reached: Promise.withResolvers(),
  };

  const reach = (moment: string): Promise<void> => {
    if (moment !== cut.at) {
      return Promise.resolve();
    }

    cut.reached.resolve();

    return new Promise(() => {});
  };

  fake.at = reach;

  const broken: { answer: Response | Error | null } = { answer: null };

  const answer = (key: string | null) => {
    answered.push(key);

    if (broken.answer !== null) {
      return broken.answer instanceof Error
        ? Promise.reject(broken.answer)
        : Promise.resolve(broken.answer);
    }

    return Promise.resolve(new Response(`answered ${String(key)}`));
  };

  const createParts = () => {
    const studio = createStudio({ image: settings.image, at: reach });
    const press = createPress({ slots: settings.slots, answer });

    const modelKit = defineFeature<object>()({
      name: 'model',
      subjects: {},
      migrations: [],
      uses: {
        guest: sandboxes.persistent({
          name: 'guest',
          image: 'guest:1',
          limits: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
          answer,
          carryOver: null,
        }),
      },
    });

    const guest = modelKit.uses.guest;
    const model = modelKit.feature({ operations: {} });

    const service = sandboxes.create({
      runtime: fake.runtime,
      onFailure: (failure) => {
        reporter.onFailure(failure);
      },
    });

    return {
      studio,
      press,
      guest,
      service,
      features: [...(settings.hasStudio ? [studio.feature] : []), press.feature, model],
    };
  };

  const current = { parts: createParts() };

  const first = await startTestHost({
    features: current.parts.features,
    services: [current.parts.service],
    workers,
  });

  const running = { host: first };

  return {
    fake,
    failures,
    reporter,
    settings,
    answered,
    broken,
    cut,
    clock: first.clock,
    getParts: () => current.parts,
    getHost: () => running.host,
    stop: () => running.host.host.stop({ graceMs: 30_000 }),

    // Keeps the runtime from answering at that moment until released.
    holdRuntimeAt: (held: RuntimeMoment) => {
      const reached = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      fake.at = (moment) => {
        if (moment !== held) {
          return Promise.resolve();
        }

        reached.resolve();

        return gate.promise;
      };

      return { reached: reached.promise, release: gate.resolve };
    },
    cleanUp: () => running.host.runWorker('sandboxes.clean-up'),
    moveFiles: () => running.host.runWorker('sandboxes.carry-over.studio.desktop'),
    restart: async () => {
      cut.at = null;
      cut.reached = Promise.withResolvers();
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features, [current.parts.service]);
    },
    readNotes: async () => {
      const owner = current.parts.service.owner;

      invariant(owner !== undefined, 'the service has an owner');

      const rows = await running.host.read(owner, (tx) => readSandboxRows(tx));

      return rows.map((row) => `${row.kind} ${row.state}`);
    },
    countRecords: async () => {
      const counts: Record<string, number> = {};

      for (const [name, kind] of Object.entries(SANDBOX_KINDS)) {
        const payloads = await running.host.readKindPayloads(kind);

        counts[name] = payloads.length;
      }

      return counts;
    },
    listHeld: () =>
      [...fake.held.values()].map(
        (sandbox) => `${sandbox.spec.image} ${sandbox.isAwake ? 'awake' : 'asleep'}`,
      ),
    askGuest: async () => {
      const [held] = fake.held.values();

      invariant(held?.answer !== undefined && held.answer !== null, 'a guest port listens');

      const response = await held.answer(new Request('http://127.0.0.1/v1/messages'));

      return response.text();
    },
    useOnce: async () => {
      const box = await current.parts.press.runs.open();

      await box.close();
    },
  };
}

test('it destroys a disposable sandbox and its note when it closes', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().press.runs.open();

  await box.close();
  await box.close();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test('it destroys a disposable sandbox when the signal of its use aborts', async () => {
  const ctx = await setupTest();

  const stop = new AbortController();

  await ctx.getParts().press.runs.open({ signal: stop.signal });

  stop.abort();

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  expect(ctx.listHeld()).toStrictEqual([]);
});

test('it opens no more disposable sandboxes at once than the slots, and the next once one closes', async () => {
  const ctx = await setupTest();

  const runs = ctx.getParts().press.runs;

  const first = await runs.open();

  await runs.open();

  const third = runs.open();

  await waitForQuiet();

  const heldBefore = ctx.fake.held.size;

  await first.close();

  await third;

  expect({ heldBefore, heldAfter: ctx.fake.held.size }).toStrictEqual({
    heldBefore: 2,
    heldAfter: 2,
  });
});

test('it answers an open of a kind that refuses when full with null while every slot is taken, and makes nothing for it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();
  await proofs.open();

  const refused = await proofs.open();

  expect({ refused, held: ctx.fake.held.size }).toStrictEqual({ refused: null, held: 2 });
});

test('it holds the slot of a disposable sandbox whose destroy failed, and frees it once a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  const first = await proofs.open();

  invariant(first !== null, 'a slot was free');

  await proofs.open();

  const runtime = { isDown: true };

  ctx.fake.at = (moment) =>
    moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();

  await first.close();

  const whileHeld = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(1);
  });

  const afterRetry = await proofs.open();

  expect({ whileHeld, isOpenAfterRetry: afterRetry !== null }).toStrictEqual({
    whileHeld: null,
    isOpenAfterRetry: true,
  });
});

test('it tries a failed destroy of a disposable sandbox again only 60 s on, though the clean-up runs between', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  const first = await proofs.open();

  invariant(first !== null, 'a slot was free');

  await proofs.open();

  const startedAtMs = ctx.clock.now();
  const triesAtMs: number[] = [];
  const runtime = { isDown: true };

  ctx.fake.at = (moment) => {
    if (moment !== 'destroy') {
      return Promise.resolve();
    }

    triesAtMs.push(ctx.clock.now() - startedAtMs);

    return runtime.isDown ? Promise.reject(new Error('the runtime is down')) : Promise.resolve();
  };

  await first.close();

  runtime.isDown = false;

  await ctx.cleanUp();

  const whileRetrying = await proofs.open();

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(1);
  });

  const afterRetry = await proofs.open();

  expect({ triesAtMs, whileRetrying, isOpenAfterRetry: afterRetry !== null }).toStrictEqual({
    triesAtMs: [0, 60_000],
    whileRetrying: null,
    isOpenAfterRetry: true,
  });
});

test('it refuses an open still waiting for a slot when the service stops while a failed destroy waits to retry', async () => {
  const ctx = await setupTest();

  const runs = ctx.getParts().press.runs;

  const first = await runs.open();

  await runs.open();

  const createdIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'create') {
      createdIDs.push(id);
    }

    return moment === 'destroy'
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  await first.close();

  const waiting = Promise.allSettled([runs.open()]);

  await ctx.getHost().host.stop({ graceMs: 0 });

  const [queued] = await waiting;

  expect({ queued, createdIDs, held: ctx.fake.held.size }).toStrictEqual({
    queued: {
      status: 'rejected',
      reason: expect.objectContaining({
        message: expect.stringMatching(/sandboxes service stopped/u),
      }),
    },
    createdIDs: [],
    held: 2,
  });
});

test('it holds the slot of a disposable sandbox whose caller gave up during the create until the late sandbox goes', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const asked = Promise.withResolvers<void>();
  const made = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([proofs.open({ signal: caller.signal })]);

  await asked.promise;

  caller.abort();

  const [gaveUp] = await opening;

  const runtime = { isDown: true };

  ctx.fake.at = (moment) =>
    moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();

  const whileCreating = await proofs.open();

  made.resolve();

  await waitFor(() => {
    expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(['destroy']);
  });

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(1);
  });

  const afterRetry = await proofs.open();

  expect({
    gaveUp: gaveUp.status,
    whileCreating,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({
    gaveUp: 'rejected',
    whileCreating: null,
    whileRetrying: null,
    isOpenAfterRetry: true,
  });
});

test('it holds the slot of a disposable sandbox that the runtime made and then failed to set up, until a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const runtime = { isSetUpBroken: true, isDown: true };
  const brokenIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'created' && runtime.isSetUpBroken) {
      brokenIDs.push(id);

      return Promise.reject(new Error('the setup failed'));
    }

    return moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  const [failed] = await Promise.allSettled([proofs.open()]);

  runtime.isSetUpBroken = false;

  await waitFor(() => {
    expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(['create', 'destroy']);
  });

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect([...ctx.fake.held.keys()]).not.toIncludeAnyMembers(brokenIDs);
  });

  const afterRetry = await proofs.open();

  expect({
    failed: failed.status,
    broken: brokenIDs.length,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({
    failed: 'rejected',
    broken: 1,
    whileRetrying: null,
    isOpenAfterRetry: true,
  });
});

test('it frees the slot of a disposable sandbox whose failed destroy the reporter fails to report, once a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const runtime = { isSetUpBroken: true, isDown: true };
  const brokenIDs: string[] = [];
  const reported: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'created' && runtime.isSetUpBroken) {
      brokenIDs.push(id);

      return Promise.reject(new Error('the setup failed'));
    }

    return moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  ctx.reporter.onFailure = (failure) => {
    reported.push(failure.doing);
    throw new Error('the reporter failed');
  };

  const [failed] = await Promise.allSettled([proofs.open()]);

  runtime.isSetUpBroken = false;

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect([...ctx.fake.held.keys()]).not.toIncludeAnyMembers(brokenIDs);
  });

  const afterRetry = await proofs.open();

  expect({
    failed: failed.status,
    reported,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({
    failed: 'rejected',
    reported: ['create', 'destroy'],
    whileRetrying: null,
    isOpenAfterRetry: true,
  });
});

test('it holds the slot of a disposable sandbox whose caller gave up during a setup that then failed, until a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const asked = Promise.withResolvers<void>();
  const setUp = Promise.withResolvers<void>();
  const runtime = { isSettingUp: true, isDown: true };
  const brokenIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'created' && runtime.isSettingUp) {
      runtime.isSettingUp = false;

      brokenIDs.push(id);
      asked.resolve();

      return setUp.promise;
    }

    return moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([proofs.open({ signal: caller.signal })]);

  await asked.promise;

  caller.abort();

  const [gaveUp] = await opening;

  setUp.reject(new Error('the setup failed'));

  await waitFor(() => {
    expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(['create', 'destroy']);
  });

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect([...ctx.fake.held.keys()]).not.toIncludeAnyMembers(brokenIDs);
  });

  const afterRetry = await proofs.open();

  expect({
    gaveUp: gaveUp.status,
    broken: brokenIDs.length,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({
    gaveUp: 'rejected',
    broken: 1,
    whileRetrying: null,
    isOpenAfterRetry: true,
  });
});

test('it frees the slot of a create that its caller gave up on once the 120 s limit for the create ends', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return new Promise(() => {});
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([proofs.open({ signal: caller.signal })]);

  await asked.promise;

  caller.abort();

  await opening;

  ctx.fake.at = () => Promise.resolve();

  const whileCreating = await proofs.open();

  ctx.clock.advance(120_000);

  await waitFor(async () => {
    const afterLimit = await proofs.open();

    expect(afterLimit).not.toBeNull();
  });

  expect(whileCreating).toBeNull();
});

test('it holds the slot of a disposable sandbox whose caller gave up during a setup that failed just as the 120 s limit for the create ended, until a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const asked = Promise.withResolvers<void>();
  const setUp = Promise.withResolvers<void>();
  const runtime = { isSettingUp: true, isDown: true };
  const brokenIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'created' && runtime.isSettingUp) {
      runtime.isSettingUp = false;

      brokenIDs.push(id);
      asked.resolve();

      return setUp.promise;
    }

    return moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([proofs.open({ signal: caller.signal })]);

  await asked.promise;

  caller.abort();

  const [failed] = await opening;

  ctx.clock.advance(120_000);
  setUp.reject(new Error('the setup failed'));

  await waitFor(() => {
    expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(['create', 'destroy']);
  });

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect([...ctx.fake.held.keys()]).not.toIncludeAnyMembers(brokenIDs);
  });

  const afterRetry = await proofs.open();

  expect({
    failed: failed.status,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({ failed: 'rejected', whileRetrying: null, isOpenAfterRetry: true });
});

test('it holds the slot of a disposable sandbox whose setup failed just as the 120 s limit for the create ended, until a retry 60 s on destroys it', async () => {
  const ctx = await setupTest();

  const proofs = ctx.getParts().press.proofs;

  await proofs.open();

  const asked = Promise.withResolvers<void>();
  const setUp = Promise.withResolvers<void>();
  const runtime = { isSettingUp: true, isDown: true };
  const brokenIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'created' && runtime.isSettingUp) {
      runtime.isSettingUp = false;

      brokenIDs.push(id);
      asked.resolve();

      return setUp.promise;
    }

    return moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : Promise.resolve();
  };

  const opening = Promise.allSettled([proofs.open()]);

  await asked.promise;

  ctx.clock.advance(120_000);
  setUp.reject(new Error('the setup failed'));

  const [failed] = await opening;

  await waitFor(() => {
    expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(['create', 'destroy']);
  });

  const whileRetrying = await proofs.open();

  runtime.isDown = false;

  ctx.clock.advance(60_000);

  await waitFor(() => {
    expect([...ctx.fake.held.keys()]).not.toIncludeAnyMembers(brokenIDs);
  });

  const afterRetry = await proofs.open();

  expect({
    failed: failed.status,
    whileRetrying,
    isOpenAfterRetry: afterRetry !== null,
  }).toStrictEqual({ failed: 'rejected', whileRetrying: null, isOpenAfterRetry: true });
});

test('it destroys a sandbox that the runtime makes after its caller gave up', async () => {
  const ctx = await setupTest();

  const made = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const opening = ctx.getParts().press.runs.open();
  const outcome = Promise.allSettled([opening]);

  await asked.promise;

  ctx.clock.advance(120_000);

  const [answer] = await outcome;

  made.resolve();

  await waitFor(async () => {
    const notes = await ctx.readNotes();

    expect(notes).toStrictEqual([]);
  });

  expect({ answer: answer.status, held: ctx.listHeld() }).toStrictEqual({
    answer: 'rejected',
    held: [],
  });
});

test.each([
  { moment: 'create' },
  { moment: 'created' },
  { moment: 'destroy' },
  { moment: 'destroyed' },
])('it leaves no disposable sandbox when nixie dies at $moment', async (row) => {
  const ctx = await setupTest();

  ctx.cut.at = row.moment;
  void ctx.useOnce();

  await ctx.cut.reached.promise;

  await ctx.restart();
  await ctx.cleanUp();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test('it leaves no disposable sandbox when nixie dies while it is in use', async () => {
  const ctx = await setupTest();

  await ctx.getParts().press.runs.open();
  await ctx.restart();
  await ctx.cleanUp();

  const notes = await ctx.readNotes();

  expect({ held: ctx.listHeld(), notes }).toStrictEqual({ held: [], notes: [] });
});

test.each([
  {
    title: 'destroys no other sandbox that an earlier nixie left',
    moment: 'destroy',
    leave: async (parts) => {
      await parts.press.runs.open();
      await parts.press.runs.open();
    },
    atStop: ['press:1 awake'],
    afterStart: [],
  },
  {
    title: 'puts no other kept sandbox to sleep',
    moment: 'sleep',
    leave: async (parts) => {
      await parts.guest.open('thread-1');
      await parts.guest.open('thread-2');
    },
    atStop: ['guest:1 asleep', 'guest:1 awake'],
    afterStart: ['guest:1 asleep', 'guest:1 asleep'],
  },
] satisfies {
  title: string;
  moment: RuntimeMoment;
  leave: (parts: ReturnType<Awaited<ReturnType<typeof setupTest>>['getParts']>) => Promise<void>;
  atStop: string[];
  afterStart: string[];
}[])('it $title once nixie begins to stop, and does after the next start', async (row) => {
  const ctx = await setupTest('running');

  await row.leave(ctx.getParts());

  const held = ctx.holdRuntimeAt(row.moment);

  await ctx.restart();

  await held.reached;

  const stopping = ctx.stop();

  held.release();

  await stopping;

  const atStop = ctx.listHeld();

  await ctx.restart();

  await waitForQuiet();

  expect({ atStop: atStop.toSorted(), afterStart: ctx.listHeld() }).toStrictEqual({
    atStop: row.atStop,
    afterStart: row.afterStart,
  });
});

test('it leaves a disposable sandbox alone while it is in use', async () => {
  const ctx = await setupTest();

  await using box = await ctx.getParts().press.runs.open();

  await ctx.cleanUp();

  const ran = await box.exec({ argv: ['true'] });

  expect(ran.code).toBe(0);
});

test('it tries again to destroy a sandbox that would not go, and reports it', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.fake.at = (moment) =>
    moment === 'destroy' ? Promise.reject(new Error('busy')) : Promise.resolve();

  await ctx
    .getHost()
    .write(ctx.getParts().studio.feature, (tx) => ctx.getParts().studio.remove(tx.wired));

  await Promise.allSettled([ctx.cleanUp()]);

  const notes = await ctx.readNotes();

  ctx.fake.at = () => Promise.resolve();

  await ctx.cleanUp();

  expect({
    notes,
    doing: ctx.failures.map((failure) => failure.doing),
    held: ctx.listHeld(),
  }).toStrictEqual({ notes: ['studio.desktop leaving'], doing: ['destroy'], held: [] });
});

test('it shares a persistent sandbox between those who open it, and puts it to sleep after the last', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const first = await guest.open('thread-1');
  const second = await guest.open('thread-1');

  await first.close();

  const between = ctx.listHeld();

  await second.close();

  expect({
    isSameSandbox: first.sandboxID === second.sandboxID,
    between,
    after: ctx.listHeld(),
  }).toStrictEqual({
    isSameSandbox: true,
    between: ['guest:1 awake'],
    after: ['guest:1 asleep'],
  });
});

test('it calls the answer of a persistent kind with the key of the sandbox the guest is in', async () => {
  const ctx = await setupTest();

  await ctx.getParts().guest.open('thread-1');

  const text = await ctx.askGuest();

  expect({ text, answered: ctx.answered }).toStrictEqual({
    text: 'answered thread-1',
    answered: ['thread-1'],
  });
});

test('it reports an answer that throws, and gives the guest an empty answer', async () => {
  const ctx = await setupTest();

  const error = new Error('the marrowfat bed flooded');

  const box = await ctx.getParts().guest.open('thread-1');

  ctx.broken.answer = error;

  const text = await ctx.askGuest();

  expect({ text, failures: ctx.failures }).toStrictEqual({
    text: '',
    failures: [{ sandboxID: box.sandboxID, kind: 'model.guest', doing: 'answer', error }],
  });
});

test('it reports an answer to a woken sandbox whose body fails, and cuts the body', async () => {
  const ctx = await setupTest();

  const error = new Error('the marrowfat bed flooded');

  const first = await ctx.getParts().guest.open('thread-1');

  await first.close();

  const box = await ctx.getParts().guest.open('thread-1');

  ctx.broken.answer = new Response(
    new ReadableStream({
      pull: (controller) => {
        controller.error(error);
      },
    }),
  );

  const [asked] = await Promise.allSettled([ctx.askGuest()]);

  expect({ asked, failures: ctx.failures }).toStrictEqual({
    asked: { status: 'rejected', reason: undefined },
    failures: [{ sandboxID: box.sandboxID, kind: 'model.guest', doing: 'answer', error }],
  });
});

test('it calls the answer of a disposable kind with no key', async () => {
  const ctx = await setupTest();

  await ctx.getParts().press.runs.open();

  const text = await ctx.askGuest();

  expect({ text, answered: ctx.answered }).toStrictEqual({
    text: 'answered null',
    answered: [null],
  });
});

test('it writes one record for each create, sleep, wake and destroy', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const first = await guest.open('thread-1');
  const created = await ctx.countRecords();

  await first.close();

  const slept = await ctx.countRecords();
  const second = await guest.open('thread-1');
  const woken = await ctx.countRecords();

  await ctx
    .getHost()
    .write(ctx.getParts().press.feature, (tx) => guest.remove(tx.wired, 'thread-1'));

  await ctx.cleanUp();

  const destroyed = await ctx.countRecords();

  await second.close();

  expect({ created, slept, woken, destroyed }).toStrictEqual({
    created: { began: 1, ready: 1, slept: 0, woken: 0, leaving: 0, gone: 0 },
    slept: { began: 1, ready: 1, slept: 1, woken: 0, leaving: 0, gone: 0 },
    woken: { began: 1, ready: 1, slept: 1, woken: 1, leaving: 0, gone: 0 },
    destroyed: { began: 1, ready: 1, slept: 1, woken: 1, leaving: 1, gone: 1 },
  });
});

test('it records no second sleep when a restart finds a persistent sandbox asleep', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();
  await ctx.restart();
  await ctx.cleanUp();

  const records = await ctx.countRecords();

  expect(records).toStrictEqual({
    began: 1,
    ready: 1,
    slept: 1,
    woken: 0,
    leaving: 0,
    gone: 0,
  });
});

test('it wakes a persistent sandbox with its files after a restart', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');
  await ctx.restart();
  await ctx.cleanUp();

  const asleep = ctx.listHeld();

  const profile = await ctx.getParts().studio.read('profile');

  expect({ asleep, profile, held: ctx.listHeld() }).toStrictEqual({
    asleep: ['studio:1 asleep'],
    profile: 'signed in',
    held: ['studio:1 awake'],
  });
});

test('it carries a persistent sandbox over to a new image with nobody opening it, then destroys the old one', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();
  await ctx.cleanUp();
  await ctx.moveFiles();

  const moved = ctx.listHeld();

  const profile = await ctx.getParts().studio.read('profile');
  const isNew = await ctx.getParts().studio.readIsNew();

  expect({ moved, profile, isNew, held: ctx.listHeld() }).toStrictEqual({
    moved: ['studio:2 asleep'],
    profile: 'signed in',
    isNew: false,
    held: ['studio:2 awake'],
  });
});

test.each([
  { moment: 'open' },
  { moment: 'create' },
  { moment: 'created' },
  { moment: 'carried' },
  { moment: 'destroy' },
  { moment: 'destroyed' },
])('it loses nothing when nixie dies at $moment of an image change', async (row) => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();
  await ctx.cleanUp();

  ctx.cut.at = row.moment;
  void ctx.moveFiles();

  await ctx.cut.reached.promise;

  await ctx.restart();
  await ctx.cleanUp();
  await ctx.moveFiles();

  const profile = await ctx.getParts().studio.read('profile');
  const notes = await ctx.readNotes();

  expect({ profile, held: ctx.listHeld(), notes }).toStrictEqual({
    profile: 'signed in',
    held: ['studio:2 awake'],
    notes: ['studio.desktop ready'],
  });
});

test('it keeps the old sandbox when the carry-over fails, and tries again only once somebody used it and it sleeps', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();
  await ctx.cleanUp();

  // The old one stops answering as its files are read.
  ctx.fake.at = (moment: RuntimeMoment) => {
    if (moment === 'created') {
      for (const sandbox of ctx.fake.held.values()) {
        sandbox.isAwake = sandbox.spec.image === 'studio:2';
      }
    }

    return Promise.resolve();
  };

  await ctx.moveFiles();

  const afterFailure = ctx.listHeld();

  ctx.fake.at = () => Promise.resolve();

  await ctx.moveFiles();

  const unused = ctx.listHeld();

  const profile = await ctx.getParts().studio.read('profile');

  await ctx.moveFiles();

  const inUse = ctx.listHeld();

  await ctx.getParts().studio.close();
  await ctx.moveFiles();

  expect({
    failures: ctx.failures.map((failure) => failure.doing),
    afterFailure,
    unused,
    profile,
    inUse,
    afterUse: ctx.listHeld(),
  }).toStrictEqual({
    failures: ['carry-over'],
    afterFailure: ['studio:1 asleep'],
    unused: ['studio:1 asleep'],
    profile: 'signed in',
    inUse: ['studio:1 awake'],
    afterUse: ['studio:2 asleep'],
  });
});

test('it ends a command of a carry-over that never answers at the 120 s limit, and keeps the old sandbox', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();
  await ctx.cleanUp();

  ctx.cut.at = 'copy-out';

  const moving = ctx.moveFiles();

  await ctx.cut.reached.promise;

  ctx.clock.advance(120_000);

  await moving;

  ctx.cut.at = null;

  const profile = await ctx.getParts().studio.read('profile');

  expect({
    failures: ctx.failures.map((failure) => failure.doing),
    profile,
    held: ctx.listHeld(),
  }).toStrictEqual({
    failures: ['carry-over'],
    profile: 'signed in',
    held: ['studio:1 awake'],
  });
});

test('it puts the old sandbox back to sleep when the runtime refuses the new one', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.image = 'studio:2';

  await ctx.restart();
  await ctx.cleanUp();

  ctx.fake.at = (moment: RuntimeMoment) =>
    moment === 'create' ? Promise.reject(new Error('no such image')) : Promise.resolve();

  await ctx.moveFiles();

  await waitFor(async () => {
    const notes = await ctx.readNotes();

    expect(notes).toStrictEqual(['studio.desktop ready']);
  });

  expect(ctx.listHeld()).toStrictEqual(['studio:1 asleep']);
});

test('it puts a sandbox back to sleep when the runtime wakes it and then fails the open', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  // The container unpauses, and then its answer never starts listening.
  ctx.fake.at = (moment: RuntimeMoment) => {
    if (moment !== 'open') {
      return Promise.resolve();
    }

    for (const sandbox of ctx.fake.held.values()) {
      sandbox.isAwake = true;
    }

    return Promise.reject(new Error('the answer would not listen'));
  };

  const [failed] = await Promise.allSettled([ctx.getParts().guest.open('thread-1')]);

  await waitFor(() => {
    expect(ctx.listHeld()).toStrictEqual(['guest:1 asleep']);
  });

  expect({ failed: failed.status, failures: ctx.failures }).toStrictEqual({
    failed: 'rejected',
    failures: [
      {
        sandboxID: box.sandboxID,
        doing: 'wake',
        kind: 'model.guest',
        error: new Error('the answer would not listen'),
      },
    ],
  });
});

test('it ends an open whose wake fails though the sleep after it never answers, and gives a key that was given up a new sandbox at once, also after a clean-up', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const box = await guest.open('thread-1');

  await box.close();

  const asleep = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment === 'open') {
      return Promise.reject(new Error('the answer would not listen'));
    }

    if (moment !== 'sleep' && moment !== 'destroy') {
      return Promise.resolve();
    }

    asleep.resolve();

    return new Promise(() => {});
  };

  // long enough for the clean-up to want it gone
  ctx.clock.advance(25 * 60 * 60 * 1000);

  const [failed] = await Promise.allSettled([guest.open('thread-1')]);

  await asleep.promise;

  await ctx.cleanUp();

  await ctx
    .getHost()
    .write(ctx.getParts().press.feature, (tx) => guest.remove(tx.wired, 'thread-1'));

  const next = await guest.open('thread-1');

  expect({ failed: failed.status, isNew: next.isNew }).toStrictEqual({
    failed: 'rejected',
    isNew: true,
  });
});

test('it ends an open that waits for a sleep under way once its caller gives up, and wakes the sandbox for the next only after the sleep', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const box = await guest.open('thread-1');

  await box.close();

  const asleep = Promise.withResolvers<void>();
  const slept = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment === 'open') {
      return Promise.reject(new Error('the answer would not listen'));
    }

    asleep.resolve();

    return slept.promise;
  };

  await Promise.allSettled([guest.open('thread-1')]);

  await asleep.promise;

  // the runtime's steps after the sleep began
  const steps: string[] = [];

  ctx.fake.at = (moment) => {
    steps.push(moment);

    return Promise.resolve();
  };

  const caller = new AbortController();

  const waiting = Promise.allSettled([guest.open('thread-1', { signal: caller.signal })]);

  await ctx.readNotes();

  caller.abort();

  const [stuck] = await waiting;

  const next = guest.open('thread-1');

  await ctx.readNotes();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const before = [...steps];

  slept.resolve();

  await next;

  expect({ stuck: stuck.status, before, after: steps, held: ctx.listHeld() }).toStrictEqual({
    stuck: 'rejected',
    before: [],
    after: ['open'],
    held: ['guest:1 awake'],
  });
});

test('it ends an open whose wake never answers at the 120 s limit, and the next open of the key goes on', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'open') {
      return Promise.resolve();
    }

    asked.resolve();

    return new Promise(() => {});
  };

  const opening = Promise.allSettled([ctx.getParts().guest.open('thread-1')]);

  await asked.promise;

  ctx.fake.at = () => Promise.resolve();

  ctx.clock.advance(120_000);

  const [stuck] = await opening;

  await ctx.getParts().guest.open('thread-1');

  expect({ stuck: stuck.status, held: ctx.listHeld(), failures: ctx.failures }).toStrictEqual({
    stuck: 'rejected',
    held: ['guest:1 awake'],
    failures: [
      {
        sandboxID: box.sandboxID,
        doing: 'wake',
        kind: 'model.guest',
        error: new Error('the sandbox runtime did not answer in time'),
      },
    ],
  });
});

test('it ends an open whose wake never answers once its caller gives up, and the next open of the key goes on', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  const asked = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'open') {
      return Promise.resolve();
    }

    asked.resolve();

    return new Promise(() => {});
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([
    ctx.getParts().guest.open('thread-1', { signal: caller.signal }),
  ]);

  await asked.promise;

  ctx.fake.at = () => Promise.resolve();

  caller.abort();

  const [stuck] = await opening;

  await ctx.getParts().guest.open('thread-1');

  expect({ stuck: stuck.status, held: ctx.listHeld() }).toStrictEqual({
    stuck: 'rejected',
    held: ['guest:1 awake'],
  });
});

test('it puts a sandbox back to sleep when it wakes after its caller gave up', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  const asked = Promise.withResolvers<void>();
  const woken = Promise.withResolvers<void>();
  const slept: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'sleep') {
      slept.push(id);
    }

    if (moment !== 'open') {
      return Promise.resolve();
    }

    asked.resolve();

    return woken.promise;
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([
    ctx.getParts().guest.open('thread-1', { signal: caller.signal }),
  ]);

  await asked.promise;

  caller.abort();

  await opening;

  woken.resolve();

  await waitFor(() => {
    expect(slept).toHaveLength(1);
  });

  expect(ctx.listHeld()).toStrictEqual(['guest:1 asleep']);
});

test('it leaves a sandbox awake for its next caller when the wake that the last one gave up on answers late', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  const asked = Promise.withResolvers<void>();
  const woken = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'open') {
      return Promise.resolve();
    }

    asked.resolve();

    return woken.promise;
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([
    ctx.getParts().guest.open('thread-1', { signal: caller.signal }),
  ]);

  await asked.promise;

  ctx.fake.at = () => Promise.resolve();

  caller.abort();

  await opening;

  await ctx.getParts().guest.open('thread-1');

  woken.resolve();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  // Opens of one key take turns, so this one comes after whatever the late wake did.
  await ctx.getParts().guest.open('thread-1');

  expect(ctx.listHeld()).toStrictEqual(['guest:1 awake']);
});

test('it gives the next open a new sandbox once a sleep passed its 120 s limit, which stays awake as the late sleep lands, and lets a caller that waits its turn give up', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const box = await guest.open('thread-1');

  const asked = Promise.withResolvers<void>();
  const slept = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'sleep') {
      return Promise.resolve();
    }

    asked.resolve();

    return slept.promise;
  };

  const closing = box.close();

  await asked.promise;

  const caller = new AbortController();

  const waiting = Promise.allSettled([guest.open('thread-1', { signal: caller.signal })]);

  caller.abort();

  const [left] = await waiting;

  ctx.clock.advance(120_000);

  await closing;

  const next = await guest.open('thread-1');

  slept.resolve();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect({
    left: left.status,
    doing: ctx.failures.map((failure) => failure.doing),
    isNew: next.isNew,
    isAwake: ctx.fake.held.get(next.sandboxID)?.isAwake,
  }).toStrictEqual({ left: 'rejected', doing: ['sleep'], isNew: true, isAwake: true });
});

test('it waits for the late sleep of a sandbox whose files matter, and opens it with them', async () => {
  const ctx = await setupTest();

  const desktop = ctx.getParts().studio.desktop;

  const box = await desktop.open('main');

  await box.copyIn([{ path: 'profile', content: new TextEncoder().encode('signed in') }]);

  const asked = Promise.withResolvers<void>();
  const slept = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'sleep') {
      return Promise.resolve();
    }

    asked.resolve();

    return slept.promise;
  };

  const closing = box.close();

  await asked.promise;

  ctx.clock.advance(120_000);

  await closing;

  const opening = desktop.open('main');

  await ctx.readNotes();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  slept.resolve();

  const next = await opening;
  const [profile] = await next.copyOut(['profile']);

  expect({ isNew: next.isNew, text: new TextDecoder().decode(profile?.content) }).toStrictEqual({
    isNew: false,
    text: 'signed in',
  });
});

test('it ends an open at the 120 s limit while the runtime answers neither the wake nor the sleep after it, and gives the next open a new sandbox', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const box = await guest.open('thread-1');

  await box.close();

  const asked = { open: Promise.withResolvers<void>(), sleep: Promise.withResolvers<void>() };
  const woken = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment === 'open') {
      asked.open.resolve();

      return woken.promise;
    }

    if (moment !== 'sleep') {
      return Promise.resolve();
    }

    asked.sleep.resolve();

    return new Promise(() => {});
  };

  const opening = Promise.allSettled([guest.open('thread-1')]);

  await asked.open.promise;

  ctx.clock.advance(120_000);

  const [stuck] = await opening;

  woken.resolve();

  await asked.sleep.promise;

  const waiting = guest.open('thread-1');

  await ctx.readNotes();

  ctx.clock.advance(120_000);

  const next = await waiting;

  expect({ stuck: stuck.status, isNew: next.isNew }).toStrictEqual({
    stuck: 'rejected',
    isNew: true,
  });
});

test("it reports a create that the runtime refused, with its kind and the runtime's error", async () => {
  const ctx = await setupTest();

  const createdIDs: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    createdIDs.push(id);

    return Promise.reject(new Error('the runtime is full'));
  };

  await Promise.allSettled([ctx.getParts().press.runs.open()]);

  expect(ctx.failures).toStrictEqual([
    {
      sandboxID: createdIDs[0] ?? 'none was asked for',
      doing: 'create',
      kind: 'press.run',
      error: new Error('the runtime is full'),
    },
  ]);
});

test.each<{
  name: string;
  settle: (made: PromiseWithResolvers<void>) => void;
  doing: SandboxFailure['doing'][];
}>([
  {
    name: 'nothing when a caller gives up and the create then succeeds',
    settle: (made) => {
      made.resolve();
    },
    doing: [],
  },
  {
    name: 'a create that fails after its caller gave up',
    settle: (made) => {
      made.reject(new Error('the runtime is full'));
    },
    doing: ['create'],
  },
])('it reports $name', async (row) => {
  const ctx = await setupTest();

  const asked = Promise.withResolvers<void>();
  const made = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const caller = new AbortController();

  const opening = Promise.allSettled([ctx.getParts().press.runs.open({ signal: caller.signal })]);

  await asked.promise;

  caller.abort();

  await opening;

  row.settle(made);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  ctx.clock.advance(120_000);

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(ctx.failures.map((failure) => failure.doing)).toStrictEqual(row.doing);
});

test('it reports nothing when nixie stops during a create that then fails', async () => {
  const ctx = await setupTest();

  const asked = Promise.withResolvers<void>();
  const made = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    asked.resolve();

    return made.promise;
  };

  const opening = Promise.allSettled([ctx.getParts().press.runs.open()]);

  await asked.promise;

  await ctx.getHost().host.stop({ graceMs: 0 });

  made.reject(new Error('the runtime is stopping too'));

  await opening;

  expect(ctx.failures.map((failure) => failure.doing)).not.toContain('create');
});

test("it fails an open with the runtime's error, and makes the next one, when the reporter throws", async () => {
  const ctx = await setupTest();

  ctx.reporter.onFailure = () => {
    throw new Error('the report is lost');
  };

  ctx.fake.at = (moment) =>
    moment === 'create' ? Promise.reject(new Error('the runtime is full')) : Promise.resolve();

  const [refused] = await Promise.allSettled([ctx.getParts().press.runs.open()]);

  ctx.fake.at = () => Promise.resolve();

  await ctx.getParts().press.runs.open();

  expect({
    refused: refused.status === 'rejected' ? String(refused.reason) : 'opened',
    held: ctx.fake.held.size,
  }).toStrictEqual({ refused: 'Error: the runtime is full', held: 1 });
});

test('it never touches a sandbox that it has no note of', async () => {
  const ctx = await setupTest();

  ctx.fake.held.set('another-installation', {
    spec: {
      image: 'other:1',
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
      network: 'none',
    },
    files: new Map(),
    isAwake: true,
    answer: null,
    forwards: [],
  });

  await ctx.cleanUp();

  expect(ctx.listHeld()).toStrictEqual(['other:1 awake']);
});

test('it keeps a persistent sandbox whose feature was left out, and gives it back when the feature returns', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  ctx.settings.hasStudio = false;

  await ctx.restart();

  ctx.clock.advance(30 * 24 * 60 * 60 * 1000);

  await ctx.cleanUp();

  const without = ctx.listHeld();

  ctx.settings.hasStudio = true;

  await ctx.restart();

  const profile = await ctx.getParts().studio.read('profile');

  expect({ without, profile }).toStrictEqual({
    without: ['studio:1 asleep'],
    profile: 'signed in',
  });
});

test('it makes a new sandbox, and says so, when the runtime lost the persistent one', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');
  await ctx.restart();

  ctx.fake.held.clear();

  const isNew = await ctx.getParts().studio.readIsNew();
  const notes = await ctx.readNotes();

  expect({ isNew, notes }).toStrictEqual({ isNew: true, notes: ['studio.desktop ready'] });
});

test('it destroys a persistent sandbox with nothing that matters once nobody opened it for a day', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  ctx.clock.advance(24 * 60 * 60 * 1000 - 1);

  await ctx.cleanUp();

  const before = ctx.listHeld();

  ctx.clock.advance(1);

  await ctx.cleanUp();

  expect({ before, after: ctx.listHeld() }).toStrictEqual({
    before: ['guest:1 asleep'],
    after: [],
  });
});

test('it keeps a persistent sandbox whose kind carries over, however long nobody opens it', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');
  await ctx.restart();

  ctx.clock.advance(30 * 24 * 60 * 60 * 1000);

  await ctx.cleanUp();

  expect(ctx.listHeld()).toStrictEqual(['studio:1 asleep']);
});

test('it counts the day unopened from the last close, across restarts', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  ctx.clock.advance(23 * 60 * 60 * 1000);

  await ctx.restart();

  ctx.clock.advance(60 * 60 * 1000);

  await ctx.restart();
  await ctx.cleanUp();

  expect(ctx.listHeld()).toStrictEqual([]);
});

test('it keeps a persistent sandbox that was open when nixie stopped, however long it slept before', async () => {
  const ctx = await setupTest();
  const box = await ctx.getParts().guest.open('thread-1');

  await box.close();

  ctx.clock.advance(25 * 60 * 60 * 1000);

  await ctx.getParts().guest.open('thread-1');
  await ctx.restart();
  await ctx.cleanUp();

  expect(ctx.listHeld()).toStrictEqual(['guest:1 asleep']);
});

test('it destroys a persistent sandbox that was given up, even while it is open, and starts anew', async () => {
  const ctx = await setupTest();

  await ctx.getParts().studio.write('profile', 'signed in');

  await ctx
    .getHost()
    .write(ctx.getParts().studio.feature, (tx) => ctx.getParts().studio.remove(tx.wired));

  await ctx.cleanUp();

  const held = ctx.listHeld();

  await ctx.restart();

  const isNew = await ctx.getParts().studio.readIsNew();

  expect({ held, isNew }).toStrictEqual({ held: [], isNew: true });
});

test('it opens a new sandbox at once for a key that was given up, though the old one never answers', async () => {
  const ctx = await setupTest();

  const guest = ctx.getParts().guest;

  const old = await guest.open('thread-1');

  const slept: string[] = [];

  ctx.fake.at = (moment, id) => {
    if (moment === 'sleep') {
      slept.push(id);
    }

    return moment === 'sleep' || moment === 'destroy' ? new Promise(() => {}) : Promise.resolve();
  };

  await ctx
    .getHost()
    .write(ctx.getParts().press.feature, (tx) => guest.remove(tx.wired, 'thread-1'));

  await old.close();

  const next = await guest.open('thread-1');

  // A paused nixie destroys nothing, so the old one still goes to sleep.
  expect({ isNew: next.isNew, slept: slept.length }).toStrictEqual({ isNew: true, slept: 1 });
});

test('it gives nobody a sandbox whose key was given up while it was being made', async () => {
  const ctx = await setupTest();

  const making = Promise.withResolvers<void>();

  ctx.fake.at = (moment) => (moment === 'created' ? making.promise : Promise.resolve());

  const opening = Promise.allSettled([ctx.getParts().studio.readIsNew()]);

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(1);
  });

  await ctx
    .getHost()
    .write(ctx.getParts().studio.feature, (tx) => ctx.getParts().studio.remove(tx.wired));

  making.resolve();

  const [answer] = await opening;
  const notes = await ctx.readNotes();

  expect({ answer: answer.status, held: ctx.listHeld(), notes }).toStrictEqual({
    answer: 'rejected',
    held: [],
    notes: [],
  });
});

test('it cleans up nothing while all of nixie is paused, as after a restore', async () => {
  const ctx = await setupTest();

  await ctx.getParts().press.runs.open();
  await ctx.restart();
  await ctx.getHost().capability().act('kernel.pause', {});
  await ctx.cleanUp();

  const paused = ctx.listHeld();

  await ctx.getHost().capability().act('kernel.resume', {});
  await ctx.cleanUp();

  expect({ paused, resumed: ctx.listHeld() }).toStrictEqual({
    paused: ['press:1 awake'],
    resumed: [],
  });
});

test('it refuses to compile a persistent kind that leaves out carryOver', () => {
  type PersistentKindInput = Parameters<typeof sandboxes.persistent>[0];

  expectTypeOf<Omit<PersistentKindInput, 'carryOver'>>().not.toExtend<PersistentKindInput>();
});

test('it types the open of a disposable kind as one that may answer null unless the kind waits when full', () => {
  const kind: DisposableKind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    whenFull: 'refuse',
  };

  const unknown = sandboxes.disposable(kind);
  const waits = sandboxes.disposable({ ...kind, whenFull: 'wait' });

  expectTypeOf(unknown.open).returns.toEqualTypeOf<Promise<OpenSandbox | null>>();
  expectTypeOf(waits.open).returns.toEqualTypeOf<Promise<OpenSandbox>>();
});

test('it refuses the next call of a send attempt past its limit, and serves the others who have it open', async () => {
  const fake = createFakeRuntime();

  const kit = defineFeature<object>()({
    name: 'crier',
    subjects: {},
    migrations: [],
    uses: {
      tower: sandboxes.persistent({
        name: 'tower',
        image: 'tower:1',
        limits: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
        carryOver: null,
      }),
    },
  });

  const late = Promise.withResolvers<PromiseSettledResult<unknown>>();

  const cry = kit.operation({
    description: 'Cries the news from the tower.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'service', id: 'town' }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: () => ({ sentence: 'Cry the news.', fields: [] }),
    apply: (tx) => tx.send({}),
    send: {
      intent: z.object({}),
      retry: { kind: 'never' },
      attempt: async (_intent, context) => {
        const box = await kit.uses.tower.open('tower-1', { signal: context.signal });

        const cut = Promise.withResolvers<undefined>();

        context.signal.addEventListener('abort', () => {
          cut.resolve(undefined);
        });

        await cut.promise;

        const [next] = await Promise.allSettled([box.exec({ argv: ['cry'] })]);

        late.resolve(next);

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  const host = await startTestHost({
    features: [kit.feature({ operations: { 'crier.cry': cry } })],
    services: [sandboxes.create({ runtime: fake.runtime, onFailure: () => {} })],
  });

  await host.capability().act('crier.cry', {});

  await waitForQuiet();

  const other = await kit.uses.tower.open('tower-1');

  host.clock.advance(60_000);

  const refused = await late.promise;
  const served = await other.exec({ argv: ['ring'] });

  await other.close();

  expect({ refused, served: served.code }).toStrictEqual({
    refused: { status: 'rejected', reason: new Error('the use of this sandbox has ended') },
    served: 0,
  });
});
