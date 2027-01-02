import { expect, mock, test } from 'bun:test';
import { agent, createModelWords } from '@heynixie/agent';
import type {
  GateDecision,
  ToolOutcome,
  ToolSpec,
  ToolStep,
  ToolUse,
  ToolWording,
} from '@heynixie/agent';
import { buildFakeFiles, createSurfaceHost, openSurfaces } from '@heynixie/agent/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import {
  buildMarket,
  forgetAndReadTraces,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { Next, Replay } from '@heynixie/script-replay';
import { openTestProcess } from '@heynixie/script-replay/test-utils';
import { threads } from '@heynixie/threads';
import type { Step } from '@heynixie/threads';
import { buildBench, buildYard } from '@heynixie/threads/test-utils';
import type { BenchScope } from '@heynixie/threads/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createExecuteSurface } from './create-execute-surface.ts';
import { buildShed } from './test-utils/build-shed.ts';
import type { CreateExecuteSurfaceOptions } from './types.ts';

async function setupTest(listShownItems?: CreateExecuteSurfaceOptions['listShownItems']) {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const engine = await openTestProcess();

  const runtime = createFakeRuntime();

  // isSleepOver: each sleep of the surface ends at once, while no worker's does.
  const place = { zone: 'Australia/Sydney', isSleepOver: false };

  // What the next start of nixie calls each tool, and says of it.
  const wording: { tools: Readonly<Record<string, ToolWording>> } = {
    tools: {
      'shed.look': {
        description: 'Says when the shed was open.',
        fields: { atMs: 'Another time to say. To open a door, use doors_open.' },
        alongside: {
          'yard.plant': 'To plant a seed, use yard_plant.',
          'yard.dig': 'To dig a bed, use yard_dig.',
        },
      },
      'shed.open-door': { name: 'doors_open' },
    },
  };

  const planted: string[] = [];
  const fetched: string[] = [];

  // Runs at each named moment, so a test can crash nixie there.
  const moments: { at: (moment: string) => Promise<void> } = { at: () => Promise.resolve() };

  const outside: { fetch: (page: string) => Promise<string>; onPlant: (seed: string) => void } = {
    fetch: (page) => Promise.resolve(`the page ${page}`),
    onPlant: () => {},
  };

  // How the next replays go, before the engine's own.
  const nexts: Next[] = [];
  const replays = { count: 0 };

  const replay: Replay = async (script, heard, signal) => {
    replays.count += 1;

    await moments.at('replay');

    const next = nexts.shift();

    return next ?? engine.replay(script, heard, signal);
  };

  // What the bench's next steps do, each with the bench's own tools.
  const turns: {
    uses: readonly string[];
    signal: AbortSignal;
    toolName: string;

    // Another tool that the turn uses, and what it then saw.
    other: string | null;
    seen: {
      readonly tools: readonly string[];
      readonly description: string | undefined;
      readonly catalog: ToolSpec['catalog'];
      readonly other: ToolOutcome;

      // What a use of execute that names no code came to, with the tools that the turn read.
      readonly refused: ToolOutcome;
    } | null;
  } = {
    uses: [],
    signal: new AbortController().signal,
    toolName: 'execute',
    other: null,
    seen: null,
  };

  const gate: { decide: (operation: string) => GateDecision } = { decide: () => ({ kind: 'run' }) };
  const outcomes: ToolOutcome[] = [];
  const firstOutcome = Promise.withResolvers<ToolOutcome>();

  const heard: {
    readonly threadID: string;
    readonly type: string;
    readonly value: unknown;
  }[] = [];

  const firstMessage = Promise.withResolvers<(typeof heard)[number]>();
  const names = ['yard.plant', 'yard.fetch', 'yard.dig', 'yard.unlock', 'yard.forget'];

  const table = {
    bench: [
      ...names,
      'shed.look',
      'shed.open-door',
      'shed.read-letter',
      'shed.post',
      'scripts.run',
      'scripts.result',
      'scripts.stop',
      'what market brings',
    ],
  };

  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const toolWording = wording.tools;

    const words = createModelWords({
      readZone: () => Promise.resolve(place.zone),
      files: buildFakeFiles(),
    });

    // A script's answers are worded in the write that keeps them.
    const heardWords = {
      ...words,
      resolveOutput: async (...args: Parameters<typeof words.resolveOutput>) => {
        await moments.at('hear');

        return words.resolveOutput(...args);
      },
    };

    const execute = createExecuteSurface({
      ...(listShownItems === undefined ? {} : { listShownItems }),
      process: { ...engine, replay },
      words: heardWords,
      ownerName: 'your human',
      readZone: async () => {
        await moments.at('fix');

        return place.zone;
      },
      clock: {
        now: () => running.host.clock.now(),
        sleep: (...args) =>
          place.isSleepOver ? Promise.resolve() : running.host.clock.sleep(...args),
      },
      listHiddenOperations: () => ['yard.dig'],
      abilities: {
        'yard.plant': 'plant seeds',
        'yard.dig': 'dig beds',
        'shed.post': 'post letters',
        'shed.look': 'look into the shed',
      },
      example: { operation: 'shed.open-door', code: "await nixie.doors.open({ door: 'back' });" },
      log: () => {},
    });

    const toolsFor = (step: ToolStep) => {
      const host = createSurfaceHost({
        host: running.host.host,
        words,
        findListing: running.host.capability().findListing,
      });

      return openSurfaces(
        { ...host, clock: running.host.clock },
        {
          ownerName: 'your human',
          startsLoaded: ['shed.look'],
          toolWording,
          gate: (query) => Promise.resolve(gate.decide(query.operation)),
        },
        [execute.surface],
      ).forStep(step);
    };

    const bench = buildBench({
      runStep: async (step: Step<BenchScope>) => {
        const unread = await step.unread();

        for (const message of unread) {
          if (message.type !== 'threads.text') {
            const delivery = { threadID: step.thread.id, type: message.type, value: message.value };

            heard.push(delivery);
            firstMessage.resolve(delivery);
          }
        }

        const buildUse = (name: string, toolUseID: string, input: unknown): ToolUse => ({
          threadID: step.thread.id,
          toolUseID,
          name,
          input,
          seenItems: [],
          loaded: null,
          signal: AbortSignal.any([turns.signal, step.stopped]),
        });

        if (turns.other !== null) {
          const surface = toolsFor(step);

          const list = await step.commit((tx) =>
            surface.readTools({ wired: tx.wired, canLoad: true, carried: [] }),
          );

          turns.seen = {
            tools: list.loaded.map((tool) => tool.name),
            description: list.loaded.find((tool) => tool.name === 'execute')?.description,
            catalog: list.loaded.find((tool) => tool.name === 'execute')?.catalog,
            other: await surface.use(buildUse(turns.other, 'other', {})),
            refused: await surface.use({
              ...buildUse('execute', 'refused', {}),
              loaded: list.loaded,
            }),
          };
        }

        await Promise.all(
          turns.uses.map(async (code, index) => {
            const use = buildUse(turns.toolName, `use-${String(index)}`, { code });

            const outcome = await toolsFor(step).use(use);

            outcomes[index] = outcome;

            if (index === 0) {
              firstOutcome.resolve(outcome);
            }
          }),
        );

        await step.commit((tx) => tx.take(unread));
      },
    });

    const service = threads.create({
      capability: kernelPorts.capability,
      worker: assistant.id,
      isUserMessage: (id) => id === user.id,
      operationsFor: (kind) => (kind === 'bench' ? table.bench : []),
      isKindNamed: (kind) => kind !== 'scripts',
      wakeLimit: { times: 4 },
      giveFiles: async () => {
        await moments.at('tell');

        return null;
      },
    });

    const yard = buildYard({
      dig: (bed) => Promise.resolve(`dug ${bed}`),
      fetch: (page) => {
        fetched.push(page);

        return outside.fetch(page);
      },
      plant: async (seed) => {
        planted.push(seed);
        outside.onPlant(seed);

        await moments.at('plant');
      },
    });

    const boxes = sandboxes.create({ runtime: runtime.runtime, onFailure: () => {} });

    // The bench steps its own threads, so no model runs.
    const assistantAgent = agent.create({
      harness: null,
      model: { readModel: () => Promise.reject(new Error('no thread here has a model')) },
      scrubber: { scrubText: (text) => text, scanText: () => null },
      startsLoaded: ['shed.look'],
      surfaces: [execute.surface],
      toolWording,
      readContext: () => Promise.resolve([]),
      words,
      files: buildFakeFiles(),
      ownerName: 'your human',
      appVersion: '2.0.0',
      outage: null,
    });

    return {
      words,
      execute,
      bench,
      service,
      features: [bench.feature, execute.feature, yard, buildShed(), buildMarket()],
      services: [service, boxes, assistantAgent],
    };
  };

  const current: { parts: ReturnType<typeof createParts> } = { parts: createParts() };

  const first = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: current.parts.features,
    services: current.parts.services,
    actors: [user, assistant],
    startMs: Date.parse('2027-01-04T00:00:00Z'),
    policy: async (_wired, action) => {
      await moments.at(`judge ${action.operation}`);

      return {
        kind:
          action.operation === 'yard.plant' && JSON.stringify(action.input).includes('oak')
            ? 'ask'
            : 'allow',
        reason: { text: 'an oak is big', credits: [] },
      };
    },
    outbox: (wired, notice) => current.parts.service.outbox(wired, notice),
    workers: 'running',
  });

  const running = { host: first };

  // The agent gives the words their host as it starts.
  const bindWords = (): void => {
    createSurfaceHost({ host: running.host.host, words: current.parts.words });
  };

  bindWords();

  const answer = async (choice: 'approve' | 'reject' | 'happened') => {
    const open = await running.host.capability().act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done');

    const [question] = open.value;

    invariant(question?.description.kind === 'drawn', 'a question is open');

    return running.host.capability().act('kernel.answer', {
      questionID: question.id,
      choice,
      seenDescriptionVersion: question.description.version,
    });
  };

  const restore = async (start: { readonly isResumed?: true } = {}): Promise<void> => {
    await running.host.writeRestored({ copyID: 'copy-1', takenAtMs: running.host.clock.now() });

    running.host.clock.advance(1);

    if (start.isResumed === true) {
      await running.host.capability().actByName('kernel.resume', {});
    }

    current.parts = createParts();

    running.host = await running.host.crash(current.parts.features, current.parts.services);

    bindWords();

    await waitForQuiet();
  };

  const wake = () =>
    running.host.write(current.parts.bench.feature, (tx) =>
      current.parts.bench.messages.deliver(tx.wired, 'home', 'text', {
        key: tx.newID(),
        value: { text: 'go' },

        wake: true,
      }),
    );

  return {
    moments,
    place,
    wording,
    planted,
    fetched,
    outside,
    nexts,
    replays,
    turns,
    gate,
    outcomes,
    heard,
    table,
    runtime,
    answer,
    act: (operation: string, input: unknown) =>
      running.host.capability().actByName(operation, input),
    mayReachOutside: (operation: string) => running.host.capability().mayReachOutside(operation),
    advance: (durationMs: number) => {
      running.host.clock.advance(durationMs);
    },
    settle: async () => {
      await waitForQuiet();
      await waitForQuiet();
    },

    // Opens a thread of the bench, which runs these programs in one turn.
    run: async (codes: readonly string[], startedBy?: string) => {
      turns.uses = codes;

      await running.host.write(current.parts.bench.feature, async (tx) => {
        await current.parts.bench.work.open(tx.wired, {
          id: 'home',
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        });

        await current.parts.bench.work.begin(tx.wired, 'home', {
          run: { type: 'bench.job', id: 'run-1' },
        });
      });

      await wake();
    },
    open: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.open(tx.wired, { id, cause: [] }),
      ),
    finishHome: () =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.finish(tx.wired, 'home'),
      ),
    stopHome: () =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.stop(tx.wired, 'home'),
      ),

    // Kills nixie the nth time that a script reaches the moment, and returns once the next is up.
    crashAt: (moment: string, nth: number): Promise<void> => {
      const crashed = Promise.withResolvers<void>();
      let count = 0;

      moments.at = (reached) => {
        count += reached === moment ? 1 : 0;

        if (count < nth) {
          return Promise.resolve();
        }

        moments.at = () => Promise.resolve();
        current.parts = createParts();

        const start = async () => {
          running.host = await running.host.crash(current.parts.features, current.parts.services);

          bindWords();
        };

        crashed.resolve(start());

        // The crashed host's own work never goes on.
        return new Promise(() => {});
      };

      return crashed.promise;
    },
    restart: async () => {
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features, current.parts.services);

      bindWords();
    },
    crash: async () => {
      current.parts = createParts();

      running.host = await running.host.crash(current.parts.features, current.parts.services);

      bindWords();
    },
    waitForOutcome: () => waitFor(() => firstOutcome.promise, { label: 'the first tool result' }),
    waitForMessage: () =>
      waitFor(() => firstMessage.promise, { label: 'the first script message' }),

    // Holds a script for good as it reaches the moment, as a copy taken then finds it.
    pauseAt: (moment: string): Promise<void> => {
      const reached = Promise.withResolvers<void>();

      moments.at = (next) => {
        if (next !== moment) {
          return Promise.resolve();
        }

        moments.at = () => Promise.resolve();

        reached.resolve();

        return new Promise(() => {});
      };

      return reached.promise;
    },

    // Starts nixie on the store as one restored from a copy.
    restore,
    resume: () => running.host.capability().actByName('kernel.resume', {}),
    readScripts: () =>
      running.host.read(current.parts.execute.feature, (tx) =>
        tx.db.selectFrom('scripts_scripts').selectAll().execute(),
      ),

    readPayloads: (kind: string) => running.host.readKindPayloads(kind),
    forgetAndReadTraces: (words: string, forget: () => Promise<unknown>) =>
      forgetAndReadTraces(running.host, { words, forget }),
  };
}

test('it runs a destructured function passed to map and gives the result in the same turn', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `const { yard: { plant } } = nixie;
     const names = await Promise.all([{ seed: 'peas' }, { seed: 'kale' }].map(plant));
     return names;`,
  ]);

  const outcome = await ctx.waitForOutcome();

  expect({ planted: ctx.planted, outcome }).toStrictEqual({
    planted: ['peas', 'kale'],
    outcome: {
      kind: 'done',
      actionID: expect.any(String),
      isError: false,
      text: expect.stringContaining('"became":"done","times":2'),
      sources: [
        { type: 'scripts.script', id: expect.any(String) },
        { type: 'scripts.outcome', id: expect.any(String) },
      ],
    },
  });
});

test.each([
  ['fix', 1],
  ['plant', 1],
  ['plant', 2],
  ['plant', 3],
  ['replay', 1],
  ['hear', 1],
  ['replay', 2],
  ['hear', 2],
  ['replay', 3],
  ['hear', 3],
  ['replay', 4],
])('it plants each of 3 seeds once when nixie is killed at %s %i', async (moment, nth) => {
  const ctx = await setupTest();

  const crashed = ctx.crashAt(moment, nth);

  await ctx.run([
    `const planted = [];
     for (const seed of ['peas', 'kale', 'leek']) planted.push(await nixie.yard.plant({ seed }));
     return planted;`,
  ]);

  await crashed;

  const outcome = await ctx.waitForOutcome();
  const planted = await ctx.readPayloads('yard.planted');

  expect({ planted: planted.length, text: outcome.text }).toStrictEqual({
    planted: 3,
    text: expect.stringMatching(/"times":3.*\["planted peas","planted kale","planted leek"\]/su),
  });
});

test('it finishes parallel reads across several rounds after a crash before replay', async () => {
  const ctx = await setupTest();

  const crashed = ctx.crashAt('replay', 6);

  await ctx.run([
    `let count = 0;
     for (let round = 0; round < 7; round += 1) {
       const seen = await Promise.all(Array.from({ length: 3 }, () => nixie.shed.look({})));
       count += seen.length;
     }
     return { count };`,
  ]);

  await crashed;

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toMatch(/"times":21.*"count":21/su);
});

test('it leaves the turn while a card waits, and tells of the end once, over a restart', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);

  const waits = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.restart();
  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  await ctx.settle();

  expect({ waits: waits.text, message, count: ctx.heard.length }).toStrictEqual({
    waits: expect.stringContaining('"state":"waits"'),
    message: {
      threadID: 'home',
      type: 'scripts.ended',
      value: {
        state: 'returned',
        result: 'planted oak',
        actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
        pictures: [],
      },
    },
    count: 1,
  });
});

test('it goes on with one answer at a time, and the program catches a no', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `const send = async (seed) => {
       try { return await nixie.yard.plant({ seed }); } catch (error) { return error.kind + ': ' + error.message; }
     };
     return Promise.all(['oak 1', 'oak 2', 'oak 3'].map(send));`,
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');
  await ctx.settle();
  await ctx.answer('reject');
  await ctx.settle();

  const early = ctx.heard.length;

  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect({ early, value: message.value }).toStrictEqual({
    early: 0,
    value: expect.objectContaining({
      result: ['planted oak 1', 'rejected: your human said no', 'planted oak 3'],
    }),
  });
});

test('it finishes once the sandbox host is back, after a card that was approved without it', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];
  ctx.runtime.silence = 'the host is down';

  await ctx.answer('approve');
  await ctx.settle();

  const early = ctx.heard.length;

  ctx.runtime.silence = null;

  ctx.advance(5000);

  const message = await ctx.waitForMessage();

  expect({ early, value: message.value }).toStrictEqual({
    early: 0,
    value: expect.objectContaining({ state: 'returned' }),
  });
});

test('it says that a script waits when no sandbox opens', async () => {
  const ctx = await setupTest();

  ctx.runtime.silence = 'the host is down';

  await ctx.run(['return 1']);

  const outcome = await ctx.waitForOutcome();

  expect(outcome).toMatchObject({
    isError: false,
    text: expect.stringMatching(/"state":"waits".*does not answer, and nixie tries again/su),
  });
});

test('it goes on after 30 seconds, and a message brings a send that was slow', async () => {
  const ctx = await setupTest();

  const page = Promise.withResolvers<string>();

  ctx.outside.fetch = () => page.promise;

  await ctx.run(["return nixie.yard.fetch({ page: 'news' })"]);

  await waitFor(() => {
    expect(ctx.fetched).toHaveLength(1);
  });

  await ctx.settle();

  ctx.advance(30_000);

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  page.resolve('the news');

  const message = await ctx.waitForMessage();

  expect({ text: outcome.text, value: message.value }).toStrictEqual({
    text: expect.stringMatching(/still runs|waits/u),
    value: expect.objectContaining({ state: 'returned', result: 'the news' }),
  });
});

test('it stops the script and closes its card when the user interrupts the turn', async () => {
  const ctx = await setupTest();

  const turn = new AbortController();

  const page = Promise.withResolvers<string>();

  ctx.turns.signal = turn.signal;
  ctx.outside.fetch = () => page.promise;

  await ctx.run([
    "await Promise.all([nixie.yard.plant({ seed: 'oak' }), nixie.yard.fetch({ page: 'slow' })])",
  ]);

  await waitFor(() => {
    expect(ctx.fetched).toHaveLength(1);
  });

  ctx.turns.uses = [];

  turn.abort();

  const outcome = await ctx.waitForOutcome();

  ctx.advance(1000);

  await waitFor(async () => {
    const [script] = await ctx.readScripts();

    expect(script?.state).toBe('stopped');
  });

  const questions = await ctx.act('kernel.questions', { state: 'open' });

  page.resolve('at last');

  await ctx.settle();

  expect({ kind: outcome.kind, questions }).toStrictEqual({
    kind: 'interrupted',
    questions: expect.objectContaining({ value: [] }),
  });
});

test('it stops the script of an interrupted turn when nixie restarts before the stop is stored', async () => {
  const ctx = await setupTest();

  const turn = new AbortController();

  ctx.turns.signal = turn.signal;
  ctx.outside.fetch = () => new Promise(() => {});

  const replaying = ctx.pauseAt('replay');

  await ctx.run(["await nixie.yard.fetch({ page: 'slow' })"]);

  await replaying;

  turn.abort();

  await ctx.settle();
  await ctx.crash();
  await ctx.settle();

  ctx.advance(1000);

  await ctx.settle();

  const [script] = await ctx.readScripts();

  expect(script?.state).toBe('stopped');
});

test('it goes on with the script when nixie restarts while a turn waits for it', async () => {
  const ctx = await setupTest();

  const replaying = ctx.pauseAt('replay');

  await ctx.run(["return nixie.yard.fetch({ page: 'news' })"]);

  await replaying;

  await ctx.crash();

  const outcome = await ctx.waitForOutcome();

  expect(outcome).toMatchObject({ kind: 'done', text: expect.stringContaining('the page news') });
});

test('it ends the call of an interrupted turn while nixie can store no stop', async () => {
  const ctx = await setupTest();

  const turn = new AbortController();

  ctx.turns.signal = turn.signal;

  const replaying = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.moments.at = async (moment) => {
    if (moment === 'replay') {
      replaying.resolve();

      await goOn.promise;
    }
  };

  await ctx.run(['return 1']);

  await replaying.promise;

  ctx.turns.uses = [];
  ctx.place.isSleepOver = true;

  turn.abort();

  const outcome = await ctx.waitForOutcome();
  const [script] = await ctx.readScripts();

  goOn.resolve();

  await ctx.settle();

  expect({ kind: outcome.kind, state: script?.state }).toStrictEqual({
    kind: 'interrupted',
    state: 'open',
  });
});

test('it starts nothing more once the user has interrupted the turn', async () => {
  const ctx = await setupTest();

  const turn = new AbortController();

  const replaying = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.turns.signal = turn.signal;

  let count = 0;

  ctx.moments.at = async (moment) => {
    count += moment === 'replay' ? 1 : 0;

    if (moment === 'replay' && count === 2) {
      replaying.resolve();

      await goOn.promise;
    }
  };

  await ctx.run(["await nixie.shed.look({}); return nixie.yard.plant({ seed: 'peas' })"]);

  await replaying.promise;

  ctx.turns.uses = [];

  turn.abort();

  await ctx.settle();

  goOn.resolve();

  const outcome = await ctx.waitForOutcome();

  await ctx.settle();

  const [script] = await ctx.readScripts();

  expect({ kind: outcome.kind, state: script?.state, planted: ctx.planted }).toStrictEqual({
    kind: 'interrupted',
    state: 'stopped',
    planted: [],
  });
});

test('it calls off an action that the rules still judge when the user interrupts the turn', async () => {
  const ctx = await setupTest();

  const turn = new AbortController();

  const judging = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.turns.signal = turn.signal;

  ctx.moments.at = async (moment) => {
    if (moment === 'judge yard.plant') {
      judging.resolve();

      await goOn.promise;
    }
  };

  await ctx.run(["return nixie.yard.plant({ seed: 'peas' })"]);

  await judging.promise;

  ctx.turns.uses = [];

  turn.abort();

  await ctx.settle();

  goOn.resolve();

  const outcome = await ctx.waitForOutcome();

  await ctx.settle();

  const [script] = await ctx.readScripts();
  const planted = await ctx.readPayloads('yard.planted');

  expect({
    kind: outcome.kind,
    state: script?.state,
    planted,
    heard: ctx.heard,
  }).toStrictEqual({ kind: 'interrupted', state: 'stopped', planted: [], heard: [] });
});

test('it reads and shows each time in the zone that the script started in', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `const first = await nixie.shed.look({});
     await nixie.yard.plant({ seed: 'oak' });
     const second = await nixie.shed.look({ at: '2027-01-05T09:00' });
     return [first.openedAt, second.openedAt];`,
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];
  ctx.place.zone = 'Europe/Lisbon';

  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message.value).toMatchObject({
    result: ['2027-01-04T09:00:00+11:00', '2027-01-05T09:00:00+11:00'],
  });
});

test('it calls what a connected server brings, and keeps that answer once the tool has gone', async () => {
  const ctx = await setupTest();

  await ctx.act('market.open', { name: 'florist', words: ['greet'] });

  await ctx.run([
    `const first = await nixie.florist.greet({});
     await nixie.yard.plant({ seed: 'oak' });
     try { return [first, await nixie.florist.greet({})]; } catch (error) { return [first, error.kind]; }`,
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.act('market.close', { name: 'florist', words: ['greet'] });
  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message.value).toMatchObject({ result: ['hello', 'unreachable'] });
});

test('it continues a waiting script after the original page is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "const page = await nixie.yard.fetch({ page: 'diary' }); await nixie.yard.plant({ seed: 'oak' }); return page;",
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.act('yard.forget', { page: 'diary' });

  const questions = await ctx.act('kernel.questions', { state: 'open' });

  expect(questions).toMatchObject({ value: [expect.anything()] });

  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message).toStrictEqual({
    threadID: 'home',
    type: 'scripts.ended',
    value: {
      state: 'returned',
      result: 'the page diary',
      actions: [
        { operation: 'yard.fetch', became: 'done', times: 1 },
        { operation: 'yard.plant', became: 'done', times: 1 },
      ],
      pictures: [],
    },
  });
});

test('it keeps the page in the result of an ended script once the page is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "const page = await nixie.yard.fetch({ page: 'diary' }); await nixie.yard.plant({ seed: 'oak' }); return page;",
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');
  await ctx.waitForMessage();

  const [script] = await ctx.readScripts();
  const before = await ctx.act('scripts.result', { scriptID: script?.script_id });

  await ctx.act('yard.forget', { page: 'diary' });
  await ctx.settle();

  const after = await ctx.act('scripts.result', { scriptID: script?.script_id });

  expect(JSON.stringify(before)).toContain('the page diary');
  expect(JSON.stringify(after)).toContain('the page diary');
});

test('it names the script outcome as a source when a later operation reads its result', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'peas' })"]);
  await ctx.waitForOutcome();

  const [script] = await ctx.readScripts();
  const result = await ctx.act('scripts.result', { scriptID: script?.script_id });

  expect(result).toMatchObject({
    kind: 'done',
    sources: expect.toIncludeAllMembers([{ type: 'scripts.outcome', id: script?.outcome_id }]),
  });
});

test('it gives the program the refusal of an operation', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `try { await nixie.doors.open({ door: 'back' }); } catch (error) {
       return [error.kind, error.operation, error.refusal.lockedBy].join('/');
     }`,
  ]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain('refused/shed.open-door/a bolt');
});

test('it gives a script the mark for a secret result', async () => {
  const ctx = await setupTest();

  await ctx.run(["return (await nixie.yard.unlock({ bed: 'a' })).code"]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome).toMatchObject({
    kind: 'done',
    text: expect.stringContaining(
      'nixie-keeps-no-copy-of-this-secret-and-no-digest-of-it-only-this-mark',
    ),
    isError: false,
  });
});

test.each([
  ['a name that is close', 'await nixie.yard.plnt({})', /line 1.*closest is nixie\.yard\.plant/u],
  [
    'one that only nixie itself runs',
    "await nixie.yard.dig({ bed: 'a' })",
    /line 1.*doesn't have/u,
  ],
  ['a script that starts another', "await nixie.scripts.run({ code: '' })", /doesn't have/u],
  ['a hidden use', 'Object.keys(nixie)', /works out the name of a tool on line 1/u],
])('it stores no script that names %s', async (_what, code, said) => {
  const ctx = await setupTest();

  await ctx.run([code]);

  const outcome = await ctx.waitForOutcome();
  const scripts = await ctx.readScripts();

  expect({ outcome, scripts }).toStrictEqual({
    outcome: {
      kind: 'invalid',
      text: expect.stringMatching(said),
      isError: true,
      sources: [],
    },
    scripts: [],
  });
});

test.each([
  [
    'an operation that it never named',
    "{ operation: 'scripts.run', count: 1, input: { code: 'return 1' } }",
  ],
  [
    'a function that nixie has and its code does not call',
    "{ operation: 'yard.plant', count: 1, input: { seed: 'peas' } }",
  ],
  ['words as an operation', "{ operation: 'the words of a letter', count: 1, input: {} }"],
  ['a call out of turn', "{ operation: 'shed.look', count: 7, input: {} }"],
])('it stops a script that forges a call of %s', async (_what, call) => {
  const ctx = await setupTest();

  await ctx.run([
    `Array.prototype.splice = () => [${call}]; if (false) { nixie.shed.look({}) } return 'ok';`,
  ]);

  const outcome = await ctx.waitForOutcome();
  const scripts = await ctx.readScripts();
  const heard = await ctx.readPayloads('scripts.heard');

  expect({ states: scripts.map((one) => one.state), heard, planted: ctx.planted }).toStrictEqual({
    states: ['stopped'],
    heard: [],
    planted: [],
  });

  expect(outcome.text).toContain('asked for a call that its code does not make');
});

test.each([
  ['returns', 'return deep'],
  ['gives a call', 'return nixie.yard.plant({ seed: deep })'],
  ['leaves in a call that it never waits for', 'nixie.shed.look({ deep }); return 1'],
])('it ends a script that nests too deep a value that it %s', async (_what, code) => {
  const ctx = await setupTest();

  await ctx.run([`let deep = []; for (let at = 0; at < 1500; at += 1) deep = [deep]; ${code}`]);

  const outcome = await ctx.waitForOutcome();
  const scripts = await ctx.readScripts();

  expect({ text: outcome.text, states: scripts.map((one) => one.state) }).toStrictEqual({
    text: expect.stringContaining('nests about 100 levels deep or more'),
    states: ['stopped'],
  });
});

test('it gives the instructions of what the script names, and does nothing until they are read', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  ctx.gate.decide = (operation) => {
    asked.push(operation);

    return operation === 'yard.plant'
      ? { kind: 'stop', text: 'Plant in spring.', shownItems: ['skills:plant@1'] }
      : { kind: 'run' };
  };

  await ctx.run(["if (false) await nixie.yard.plant({ seed: 'peas' })"]);

  const outcome = await ctx.waitForOutcome();
  const scripts = await ctx.readScripts();

  expect({ asked, outcome, scripts }).toStrictEqual({
    asked: ['scripts.run', 'yard.plant'],
    outcome: {
      kind: 'gated',
      text: 'Nothing of this script ran. Read this, then send it again.\n\nPlant in spring.',
      isError: true,
      sources: [],
      shownItems: ['skills:plant@1'],
    },
    scripts: [],
  });
});

test('it passes only calls that succeeded and the returned value to the shown-items port', async () => {
  const listShownItems = mock<NonNullable<CreateExecuteSurfaceOptions['listShownItems']>>(() => [
    'verified-item',
  ]);

  const ctx = await setupTest(listShownItems);

  await ctx.run([
    `const invalid = await nixie.shed.look({ at: 'soon' }).catch((error) => error.kind);
     const sent = await nixie.yard.fetch({ page: 'forecast' });
     const planted = await nixie.yard.plant({ seed: 'marigold' });
     return { invalid, sent, planted };`,
  ]);

  const outcome = await ctx.waitForOutcome();
  const heard = await ctx.readPayloads('scripts.heard');

  const returned = { invalid: 'invalid', sent: 'the page forecast', planted: 'planted marigold' };

  expect({
    kind: outcome.kind,
    heard: heard.map((entry) => (entry.kind === 'present' ? entry.payload['answer'] : null)),
    credited: listShownItems.mock.calls,
    text: outcome.text,
    shownItems: outcome.shownItems,
  }).toStrictEqual({
    kind: 'done',
    heard: [
      expect.objectContaining({ ok: false, kind: 'invalid' }),
      { ok: true, value: 'the page forecast' },
      { ok: true, value: 'planted marigold' },
    ],
    credited: [
      ['yard.fetch', 'the page forecast', returned],
      ['yard.plant', 'planted marigold', returned],
    ],
    text: expect.stringContaining(JSON.stringify(returned)),
    shownItems: ['verified-item'],
  });
});

test('it shows the exact words without a read and gives no shown items', async () => {
  const listShownItems = mock<NonNullable<CreateExecuteSurfaceOptions['listShownItems']>>(() => [
    'verified-item',
  ]);

  const ctx = await setupTest(listShownItems);

  await ctx.run(["return 'Water each pot before sunrise.'"]);

  const outcome = await ctx.waitForOutcome();

  expect({
    kind: outcome.kind,
    heard: await ctx.readPayloads('scripts.heard'),
    credited: listShownItems.mock.calls,
    showsWords: outcome.text.includes('Water each pot before sunrise.'),
    returned: outcome.text.includes('"state":"returned"'),
    shownItems: outcome.shownItems,
  }).toStrictEqual({
    kind: 'done',
    heard: [],
    credited: [],
    showsWords: true,
    returned: true,
    shownItems: undefined,
  });
});

test.each([
  { toolName: 'execute', operation: 'scripts.run' },
  { toolName: 'scripts.run', operation: 'scripts.run' },
])(
  'it starts no script with $toolName until the instructions of $operation are read',
  async (row) => {
    const ctx = await setupTest();

    ctx.turns.toolName = row.toolName;

    ctx.gate.decide = (operation) =>
      operation === row.operation
        ? { kind: 'stop', text: 'Read how scripts work.', shownItems: [] }
        : { kind: 'run' };

    await ctx.run(['return 1']);

    const outcome = await ctx.waitForOutcome();
    const scripts = await ctx.readScripts();

    expect([outcome.kind, outcome.text, scripts]).toStrictEqual([
      'gated',
      'Read how scripts work.',
      [],
    ]);
  },
);

test('it replays once more after the engine broke, and stops at a second time with nothing new', async () => {
  const ctx = await setupTest();

  ctx.nexts.push({ kind: 'broke' });

  await ctx.run(['return 7', 'return 8']);

  const first = await ctx.waitForOutcome();

  expect(first.text).toContain('"state":"returned"');
});

test('it stops a script whose engine breaks twice in a row', async () => {
  const ctx = await setupTest();

  ctx.nexts.push({ kind: 'broke' }, { kind: 'broke' });

  await ctx.run(['return 7']);

  const outcome = await ctx.waitForOutcome();

  expect(outcome).toMatchObject({
    isError: true,
    text: expect.stringMatching(/"state":"stopped".*the engine that runs it broke twice/su),
  });
});

test('it gives up a sandbox in which nothing answers, and replays in a new one', async () => {
  const ctx = await setupTest();

  const opened: string[] = [];

  ctx.runtime.at = (moment, id) => {
    if (moment === 'create') {
      opened.push(id);
    }

    return Promise.resolve();
  };

  ctx.nexts.push({ kind: 'broke', isSilent: true });

  await ctx.run(['return 7']);

  const outcome = await ctx.waitForOutcome();

  expect({ opened: opened.length, text: outcome.text }).toStrictEqual({
    opened: 2,
    text: expect.stringContaining('"state":"returned"'),
  });
});

test('it waits when the next sandbox is silent too, and goes on once one answers', async () => {
  const ctx = await setupTest();

  const opened: string[] = [];

  ctx.runtime.at = (moment, id) => {
    if (moment === 'create') {
      opened.push(id);
    }

    return Promise.resolve();
  };

  ctx.nexts.push({ kind: 'broke', isSilent: true }, { kind: 'broke', isSilent: true });

  await ctx.run(['return 7']);

  const waits = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.settle();

  const openedAtFirst = opened.length;

  ctx.advance(5000);

  const message = await ctx.waitForMessage();

  expect({ waits: waits.text, openedAtFirst, value: message.value }).toStrictEqual({
    waits: expect.stringMatching(/"state":"waits".*does not answer, and nixie tries again/su),
    openedAtFirst: 2,
    value: expect.objectContaining({ state: 'returned', result: 7 }),
  });
});

test('it holds a silent sandbox not against a script whose engine then breaks once', async () => {
  const ctx = await setupTest();

  ctx.nexts.push({ kind: 'broke', isSilent: true }, { kind: 'broke' });

  await ctx.run(['return 7']);

  const outcome = await ctx.waitForOutcome();

  expect({ replays: ctx.replays.count, text: outcome.text }).toStrictEqual({
    replays: 3,
    text: expect.stringContaining('"state":"returned"'),
  });
});

test('it stops a script in whose sandbox nothing ever answers', async () => {
  const ctx = await setupTest();

  ctx.nexts.push(...Array.from({ length: 200 }, (): Next => ({ kind: 'broke', isSilent: true })));

  await ctx.run(['return 7']);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  for (let round = 1; round < 30; round += 1) {
    ctx.advance(5 * 60_000);

    await ctx.settle();
  }

  const message = await ctx.waitForMessage();

  expect({ value: message.value, replays: ctx.replays.count }).toStrictEqual({
    value: expect.objectContaining({
      state: 'stopped',
      why: 'the place where scripts run never answered, however often nixie tried',
    }),
    replays: 60,
  });
});

test.each([
  [
    'that it may have acted, once its card was approved',
    'approve' as const,
    'the place where scripts run never answered, however often nixie tried. Part of this may have happened. Check before you do it again',
  ],
  [
    'nothing of that, once its card was rejected',
    'reject' as const,
    'the place where scripts run never answered, however often nixie tried',
  ],
])('it says of a script whose sandbox fell silent %s', async (_what, choice, why) => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  ctx.nexts.push(...Array.from({ length: 200 }, (): Next => ({ kind: 'broke', isSilent: true })));

  await ctx.answer(choice);

  for (let round = 0; round < 30; round += 1) {
    await ctx.settle();

    ctx.advance(5 * 60_000);
  }

  const message = await ctx.waitForMessage();

  expect(message.value).toMatchObject({ state: 'stopped', why });
});

test('it tells of an approved action that ran when the script stops before it hears', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  ctx.nexts.push({ kind: 'broke' }, { kind: 'broke' });

  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect({ planted: ctx.planted, value: message.value }).toStrictEqual({
    planted: ['oak'],
    value: expect.objectContaining({
      state: 'stopped',
      actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
    }),
  });
});

test('it tells of an action that ran when you stop the script before it hears', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const replaying = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.moments.at = async (moment) => {
    if (moment === 'replay') {
      replaying.resolve();

      await goOn.promise;
    }
  };

  await ctx.answer('approve');

  await replaying.promise;

  const [script] = await ctx.readScripts();

  await ctx.act('scripts.stop', { scriptID: script?.script_id });

  goOn.resolve();

  const message = await ctx.waitForMessage();

  expect(message.value).toStrictEqual({
    state: 'stopped',
    why: 'it was stopped',
    actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
    pictures: [],
  });
});

test('it reports the outcome of an action forgotten before the script stopped', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const replaying = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.moments.at = async (moment) => {
    if (moment === 'replay') {
      replaying.resolve();

      await goOn.promise;
    }
  };

  const answered = await ctx.answer('approve');

  await replaying.promise;

  invariant(answered.kind === 'done' && answered.value.kind === 'answered');

  const planted = answered.value.result;

  invariant(planted.kind === 'done');

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: planted.actionID } });

  const [script] = await ctx.readScripts();

  await ctx.act('scripts.stop', { scriptID: script?.script_id });

  goOn.resolve();

  const message = await ctx.waitForMessage();

  expect(message.value).toStrictEqual({
    state: 'stopped',
    why: 'it was stopped',
    actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
    pictures: [],
  });
});

test('it keeps an action that ran in the outcome when the work that started the script stops', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const replaying = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.moments.at = async (moment) => {
    if (moment === 'replay') {
      replaying.resolve();

      await goOn.promise;
    }
  };

  await ctx.answer('approve');

  await replaying.promise;

  const [script] = await ctx.readScripts();

  await ctx.stopHome();

  goOn.resolve();

  await ctx.settle();

  const result = await ctx.act('scripts.result', { scriptID: script?.script_id });

  expect(result).toMatchObject({
    value: {
      state: 'stopped',
      actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
    },
  });
});

test('it stops a script through scripts.stop, and tells its caller', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const [script] = await ctx.readScripts();
  const stopped = await ctx.act('scripts.stop', { scriptID: script?.script_id });
  const message = await ctx.waitForMessage();

  expect({ stopped, value: message.value }).toStrictEqual({
    stopped: expect.objectContaining({ kind: 'done', value: { state: 'stopped' } }),
    value: expect.objectContaining({
      state: 'stopped',
      why: expect.stringContaining('1 of its calls had not ended'),
    }),
  });
});

test('it ends with the work that started it', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const [script] = await ctx.readScripts();

  await ctx.stopHome();

  const result = await ctx.act('scripts.result', { scriptID: script?.script_id });
  const questions = await ctx.act('kernel.questions', { state: 'open' });

  await ctx.settle();

  const [ended] = await ctx.readScripts();

  const isTold = ctx.heard.some((message) => message.type === 'scripts.ended');

  expect({ result, questions, state: ended?.state, isTold }).toStrictEqual({
    result: expect.objectContaining({ value: expect.objectContaining({ state: 'stopped' }) }),
    questions: expect.objectContaining({ value: [] }),
    state: 'stopped',
    isTold: false,
  });
});

test('it starts one script for each use, also with the same code twice in a turn', async () => {
  const ctx = await setupTest();

  const code = "return nixie.yard.plant({ seed: 'peas' })";

  await ctx.run([code, code]);

  await waitFor(() => {
    expect(ctx.outcomes.filter(Boolean)).toHaveLength(2);
  });

  const scripts = await ctx.readScripts();

  expect({ planted: ctx.planted, scripts: scripts.length }).toStrictEqual({
    planted: ['peas', 'peas'],
    scripts: 2,
  });
});

test('it waits for a call that the program never waited for', async () => {
  const ctx = await setupTest();

  await ctx.run(["nixie.yard.plant({ seed: 'peas' }); return 'over'"]);

  const outcome = await ctx.waitForOutcome();

  expect({ planted: ctx.planted, text: outcome.text }).toStrictEqual({
    planted: ['peas'],
    text: expect.stringContaining('"became":"done","times":1'),
  });
});

test('it keeps a fetch that finishes after Forget without writing its answer back to the script', async () => {
  const ctx = await setupTest();

  const page = Promise.withResolvers<string>();

  ctx.outside.fetch = () => page.promise;

  await ctx.run([
    "await nixie.yard.fetch({ page: 'news' }); return nixie.yard.fetch({ page: 'next' })",
  ]);

  await waitFor(() => {
    expect(ctx.fetched).toHaveLength(1);
  });

  const [script] = await ctx.readScripts();

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'scripts.script', id: script?.script_id },
  });

  page.resolve('late news');

  await waitFor(async () => {
    const [ended] = await ctx.readScripts();

    expect(ended?.state).toBe('stopped');
  });

  const pages = await ctx.readPayloads('yard.fetched');
  const heard = await ctx.readPayloads('scripts.heard');

  expect({ forgotten: forgotten.kind, pages, heard, fetched: ctx.fetched }).toStrictEqual({
    forgotten: 'done',
    pages: [{ kind: 'present', payload: { text: 'late news' } }],
    heard: [],
    fetched: ['news'],
  });
});

test('it reports an unavailable result when a waiting script loses its code', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const [script] = await ctx.readScripts();

  const scriptID = script?.script_id;

  const forgotten = await ctx.act('kernel.forget', {
    subject: { type: 'scripts.script', id: scriptID },
  });

  await ctx.settle();

  const result = await ctx.act('scripts.result', { scriptID });

  expect(forgotten.kind).toBe('done');

  expect(result).toMatchObject({
    kind: 'done',
    value: { state: 'stopped', why: 'the script result is unavailable', actions: [], pictures: [] },
  });
});

test('it keeps the code of a script once the action that asked for it is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.act('kernel.forget', {
    subject: { type: 'kernel.action', id: outcome.actionID },
  });

  await ctx.settle();

  const started = await ctx.readPayloads('scripts.started');
  const questions = await ctx.act('kernel.questions', { state: 'open' });

  expect({ started: started.map((one) => one.kind), questions }).toStrictEqual({
    started: ['present'],
    questions: expect.objectContaining({ value: [expect.anything()] }),
  });
});

test('it keeps the result of an ended script once the action that asked for it is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run(["await nixie.yard.plant({ seed: 'oak' }); return 'a red tulip'"]);

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');
  await ctx.waitForMessage();
  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: outcome.actionID } });
  await ctx.settle();

  const [script] = await ctx.readScripts();
  const result = await ctx.act('scripts.result', { scriptID: script?.script_id });
  const told = await ctx.readPayloads('threads.delivered');

  expect(result).toMatchObject({ kind: 'done', value: { state: 'returned' } });
  expect(JSON.stringify(told)).toContain('tulip');
});

test('it keeps the words of what a call returned once the source of the call is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "const page = await nixie.yard.fetch({ page: 'diary' }); await nixie.yard.plant({ seed: 'oak' }); return page;",
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');
  await ctx.waitForMessage();

  const traces = await ctx.forgetAndReadTraces('the page diary', () =>
    ctx.act('yard.forget', { page: 'diary' }),
  );

  expect(traces).toStrictEqual({
    before: expect.arrayContaining([
      'log: scripts.heard',
      'log: scripts.reported',
      'log: threads.delivered',
    ]),
    after: expect.arrayContaining([
      'log: scripts.heard',
      'log: scripts.reported',
      'log: threads.delivered',
    ]),
  });
});

test('it keeps the words of a script once the action that asked for it is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run(["await nixie.yard.plant({ seed: 'oak' }); return 'a red tulip'"]);

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');
  await ctx.waitForMessage();

  const traces = await ctx.forgetAndReadTraces('a red tulip', () =>
    ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: outcome.actionID } }),
  );

  expect(traces).toStrictEqual({
    before: expect.arrayContaining([
      'log: scripts.started',
      'log: scripts.reported',
      'log: threads.delivered',
    ]),
    after: expect.arrayContaining([
      'log: scripts.started',
      'log: scripts.reported',
      'log: threads.delivered',
    ]),
  });
});

test('it answers with the pause as the reason, and starts the script once nixie goes on', async () => {
  const ctx = await setupTest();

  ctx.gate.decide = () => ({ kind: 'run' });
  ctx.outside.onPlant = () => {};

  await ctx.run(["await nixie.yard.plant({ seed: 'oak' }); return 1"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.act('kernel.pause', {});

  const [script] = await ctx.readScripts();
  const held = await ctx.act('scripts.result', { scriptID: script?.script_id });

  expect(held).toMatchObject({
    value: { state: 'waits', why: expect.stringContaining('nixie is on hold') },
  });
});

test('it starts a script that a pause caught once nixie goes on', async () => {
  const ctx = await setupTest();

  const paused = Promise.withResolvers<unknown>();

  // The pause comes between the start of the script and its first step.
  ctx.gate.decide = () => {
    paused.resolve(ctx.act('kernel.pause', {}));

    return { kind: 'run' };
  };

  await ctx.run(["return nixie.yard.plant({ seed: 'peas' })"]);

  await paused.promise;

  await ctx.act('kernel.resume', {});

  const outcome = await ctx.waitForOutcome();

  expect(outcome.kind).toBe('done');
});

test('it tells the starter of its caller when the caller has ended', async () => {
  const ctx = await setupTest();

  await ctx.open('house');
  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"], 'house');
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.finishHome();
  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message).toMatchObject({ threadID: 'house', type: 'scripts.ended' });
});

test('it tells the caller once a call settles that the script heard of as unknown', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `let kind = '';
     try { await nixie.shed.post({ letter: 'hello' }); } catch (error) { kind = error.kind; }
     await nixie.yard.plant({ seed: 'oak' });
     return kind;`,
  ]);

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  // The first question is about the letter, and the user knows that it went.
  await ctx.answer('happened');

  const message = await ctx.waitForMessage();

  expect({ text: outcome.text, message }).toStrictEqual({
    text: expect.stringContaining('"became":"unknown"'),
    message: {
      threadID: 'home',
      type: 'scripts.settled',
      value: { operation: 'shed.post', became: 'sent' },
    },
  });
});

test('it gives the model execute and the two tools for what it starts, and points any other to a script', async () => {
  const ctx = await setupTest();

  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen).toStrictEqual({
    tools: ['execute', 'execute_result', 'execute_stop'],
    description: expect.any(String),
    catalog: expect.any(Object),
    other: expect.objectContaining({
      kind: 'invalid',
      text: 'You have no tool named shed_look. Call it from a script, with execute.',
    }),
    refused: expect.any(Object),
  });
});

test('it shows what starts loaded with the names a script passes and the words of its regular tool, names the rest, and leaves out what the thread may not use', async () => {
  const ctx = await setupTest();

  ctx.table.bench = ['yard.plant', 'yard.dig', 'shed.look', 'shed.open-door', 'scripts.run'];
  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen.catalog).toStrictEqual({
    names: ['nixie.doors.open', 'nixie.shed.look', 'nixie.yard.plant'],
    text: [
      'You may call these functions, by area, each with its input and what it returns.',
      '',
      'return await nixie.scripts.help({ area }) shows every function of an area, with each field and what it returns. Leave area out to list the areas.',
      '',
      'shed:',
      'nixie.shed.look({ at?: string }): { openedAt: string } — Says when the shed was open. To plant a seed, use nixie.yard.plant.',
      '',
      'These areas have functions too. Call nixie.scripts.help for an area before you call one of its functions:',
      'doors: nixie.doors.open',
      'yard: nixie.yard.plant',
    ].join('\n'),
  });
});

test('it says what the model can do with the functions of its thread, and no more', async () => {
  const ctx = await setupTest();

  ctx.table.bench = ['yard.plant', 'yard.dig', 'shed.look', 'scripts.run'];
  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen.description).toContain('You can plant seeds and look into the shed.');
  expect(seen.description).not.toContain('Example:');
});

test('it shows the example to a thread whose scripts can call its function', async () => {
  const ctx = await setupTest();

  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen.description).toContain("Example: await nixie.doors.open({ door: 'back' });");
});

test('it refuses a use with no code, and says nothing of a change to a tool that has not changed', async () => {
  const ctx = await setupTest();

  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen.refused.kind).toBe('invalid');
  expect(seen.refused.text).not.toContain('has changed since it was loaded');
});

test('it says what an area can do, with the form of each function and the words of its regular tool', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "return [await nixie.scripts.help({ area: 'doors' }), await nixie.scripts.help({ area: 'shed' })]",
  ]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain(
    String.raw`// Opens a door of the shed.\nnixie.doors.open({ door: string }): Promise<string>`,
  );

  expect(outcome.text).toContain(
    'Says when the shed was open. To plant a seed, use nixie.yard.plant.',
  );

  expect(outcome.text).toContain('Another time to say. To open a door, use nixie.doors.open.');
});

test('it finishes a script once an upgrade renames its function', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];
  ctx.wording.tools = { 'yard.plant': { name: 'seeds_sow' } };

  await ctx.restart();
  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message.value).toMatchObject({
    state: 'returned',
    result: 'planted oak',
    actions: [{ operation: 'yard.plant', became: 'done', times: 1 }],
  });
});

test('it counts the start of a script as work that may reach outside, so no restore starts one again', async () => {
  const ctx = await setupTest();

  expect(ctx.mayReachOutside('scripts.run')).toBeTrue();
});

test('it takes a time by the name that its help gives, and names it so when it refuses one', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `const help = await nixie.scripts.help({ area: 'shed' });
     const seen = await nixie.shed.look({ at: '2027-01-05T09:00Z' });
     const refused = await nixie.shed.look({ at: 'soon' }).catch((error) => error.message);
     return { help: help.includes('look({ at?: string') && !help.includes('Ms'), keys: Object.keys(seen), refused };`,
  ]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain(
    '{"help":true,"keys":["openedAt"],"refused":"at: must be a date and time such as 2027-01-01T09:00, read in Australia/Sydney"}',
  );
});

test('it ends a script that a restore cut, sends nothing again, and tells its caller that it may have acted', async () => {
  const ctx = await setupTest();

  const reached = ctx.pauseAt('replay');

  await ctx.run(["return await nixie.yard.fetch({ page: 'seeds' });"]);

  await reached;

  await ctx.restore();
  await ctx.resume();

  const message = await ctx.waitForMessage();
  const scripts = await ctx.readScripts();

  expect({ message, fetched: ctx.fetched, states: scripts.map((one) => one.state) }).toStrictEqual({
    message: {
      threadID: 'home',
      type: 'scripts.ended',
      value: {
        state: 'stopped',
        why: 'nixie was restored from a backup, and part of this may have happened. Check before you do it again',
        actions: [],
        pictures: [],
      },
    },
    fetched: [],
    states: ['stopped'],
  });
});

test('it ends a script that waited for a card in a restored copy, before the user resumes', async () => {
  const ctx = await setupTest();

  await ctx.run(["return await nixie.yard.plant({ seed: 'oak' });"]);
  await ctx.waitForOutcome();
  await ctx.restore();

  const scripts = await ctx.readScripts();

  expect({ states: scripts.map((one) => one.state), planted: ctx.planted }).toStrictEqual({
    states: ['stopped'],
    planted: [],
  });
});

test('it ends a script that a restore cut when the user resumes before nixie starts again', async () => {
  const ctx = await setupTest();

  const reached = ctx.pauseAt('replay');

  await ctx.run(["return await nixie.yard.fetch({ page: 'seeds' });"]);

  await reached;

  await ctx.restore({ isResumed: true });
  await ctx.waitForMessage();

  const scripts = await ctx.readScripts();

  expect({ states: scripts.map((one) => one.state), fetched: ctx.fetched }).toStrictEqual({
    states: ['stopped'],
    fetched: [],
  });
});

test('it says why a restore ended a script that had read something', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `await nixie.shed.readLetter({});
     return await nixie.yard.plant({ seed: 'oak' });`,
  ]);

  await ctx.waitForOutcome();
  await ctx.restore();
  await ctx.resume();

  const message = await ctx.waitForMessage();

  expect(message.value).toMatchObject({
    state: 'stopped',
    why: expect.stringContaining('nixie was restored from a backup'),
  });
});

test('it goes on with a script that was started after the restore', async () => {
  const ctx = await setupTest();

  await ctx.restore();
  await ctx.run(["return await nixie.yard.plant({ seed: 'peas' });"]);
  await ctx.resume();
  await ctx.settle();

  const scripts = await ctx.readScripts();

  expect(scripts.map((one) => one.state)).toStrictEqual(['returned']);
});
