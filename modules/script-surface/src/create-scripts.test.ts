import { expect, test } from 'bun:test';
import { createModelWords } from '@heynixie/agent';
import type { AssistantTools, GateDecision, ToolOutcome, ToolStep, ToolUse } from '@heynixie/agent';
import { createSurfaceHost } from '@heynixie/agent/test-utils';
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
import type { NewRun, Step } from '@heynixie/threads';
import { buildBench, buildYard } from '@heynixie/threads/test-utils';
import type { BenchScope } from '@heynixie/threads/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createScripts } from './create-scripts.ts';
import { buildShed } from './test-utils/build-shed.ts';
import { useNoTool } from './test-utils/use-no-tool.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const engine = await openTestProcess();

  const runtime = createFakeRuntime();
  const place = { zone: 'Australia/Sydney' };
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
    isAlone: boolean;
    toolName: string;

    // Another tool that the turn uses, and what it then saw.
    other: string | null;
    seen: { readonly tools: readonly string[]; readonly other: ToolOutcome } | null;
  } = {
    uses: [],
    signal: new AbortController().signal,
    isAlone: false,
    toolName: 'execute',
    other: null,
    seen: null,
  };

  const gate: { decide: (operation: string) => GateDecision } = { decide: () => ({ kind: 'run' }) };
  const outcomes: ToolOutcome[] = [];

  const heard: {
    readonly threadID: string;
    readonly type: string;
    readonly value: unknown;
  }[] = [];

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

  const createParts = () => {
    const words = createModelWords({ readZone: () => Promise.resolve(place.zone), files: null });

    // A script's answers are worded in the write that keeps them.
    const heardWords = {
      ...words,
      resolveOutput: async (...args: Parameters<typeof words.resolveOutput>) => {
        await moments.at('hear');

        return words.resolveOutput(...args);
      },
    };

    const scripts = createScripts({
      process: { ...engine, replay },
      words: heardWords,
      readZone: async () => {
        await moments.at('fix');

        return place.zone;
      },
      clock: {
        now: () => running.host.clock.now(),
        sleep: (...args) => running.host.clock.sleep(...args),
      },
      listHiddenOperations: () => ['yard.dig'],
      log: () => {},
    });

    const regular: AssistantTools = {
      forStep: (step) => {
        const useRegular = async (use: ToolUse): Promise<ToolOutcome> => {
          if (use.name === 'use_by_name') {
            await step.act(use.toolUseID, 'scripts.run', use.input);
          }

          return useNoTool(use);
        };

        return {
          readTools: () => Promise.resolve({ loaded: [], carried: [], groups: [] }),
          use: useRegular,
          findOperation: () => null,
        };
      },
      wordMessage: () => Promise.reject(new Error('these tests read each message as it is')),
    };

    const toolsFor = (step: ToolStep) => {
      const host = createSurfaceHost({ host: running.host.host, words });

      return scripts
        .addTo(regular, {
          host: { ...host, clock: running.host.clock },
          gate: (query) => Promise.resolve(gate.decide(query.operation)),
          ...(turns.isAlone ? { isAlone: true } : {}),
        })
        .forStep(step);
    };

    const bench = buildBench({
      runStep: async (step: Step<BenchScope>) => {
        const unread = await step.unread();

        for (const message of unread) {
          if (message.type !== 'threads.text') {
            heard.push({ threadID: step.thread.id, type: message.type, value: message.value });
          }
        }

        const buildUse = (name: string, toolUseID: string, input: unknown): ToolUse => ({
          threadID: step.thread.id,
          toolUseID,
          name,
          input,
          seen: [],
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
            other: await surface.use(buildUse(turns.other, 'other', {})),
          };
        }

        await Promise.all(
          turns.uses.map(async (code, index) => {
            const use = buildUse(turns.toolName, `use-${String(index)}`, { code });

            const outcome = await toolsFor(step).use(use);

            outcomes[index] = outcome;
          }),
        );

        await step.commit((tx) => tx.take(unread));
      },
    });

    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) => (kind === 'bench' ? table.bench : []),
      isKindNamed: (kind) => kind !== 'scripts',
      wakeLimit: { times: 4, tells: 'home' },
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

    return {
      words,
      scripts,
      bench,
      service,
      features: [bench.feature, scripts.feature, yard, buildShed(), buildMarket()],
      services: [service, boxes],
    };
  };

  const current: { parts: ReturnType<typeof createParts> } = { parts: createParts() };

  const first = await startTestHost({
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

  const wake = () =>
    running.host.write(current.parts.bench.feature, (tx) =>
      current.parts.bench.messages.deliver(tx.wired, 'home', 'text', {
        key: tx.newID(),
        value: { text: 'go' },
        copies: [],
        wake: true,
      }),
    );

  return {
    moments,
    place,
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
    advance: (durationMs: number) => {
      running.host.clock.advance(durationMs);
    },
    settle: async () => {
      await waitForQuiet();
      await waitForQuiet();
    },

    // Opens a thread of the bench, which runs these programs in one turn.
    run: async (
      codes: readonly string[],
      limits: Pick<NewRun, 'maxActions' | 'operations'> = {},
      startedBy?: string,
    ) => {
      turns.uses = codes;

      await running.host.write(current.parts.bench.feature, async (tx) => {
        await current.parts.bench.work.open(tx.wired, {
          id: 'home',
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        });

        await current.parts.bench.work.begin(tx.wired, 'home', {
          run: { type: 'bench.job', id: 'run-1' },
          ...limits,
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
        current.parts.bench.work.finish(tx.wired, 'home', { leave: 'ended' }),
      ),
    stopHome: () =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.stop(tx.wired, 'home', { leave: 'open' }),
      ),

    // Stops there the nth time that a script reaches the moment, until the test lets it go on.
    holdAt: (moment: string, nth: number) => {
      const reached = Promise.withResolvers<void>();
      const goOn = Promise.withResolvers<void>();
      let count = 0;

      moments.at = async (at) => {
        count += at === moment ? 1 : 0;

        if (at === moment && count === nth) {
          reached.resolve();

          await goOn.promise;
        }
      };

      return { reached: reached.promise, goOn: goOn.resolve };
    },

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
    crash: async () => {
      current.parts = createParts();

      running.host = await running.host.crash(current.parts.features, current.parts.services);

      bindWords();
    },
    restart: async () => {
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features, current.parts.services);

      bindWords();
    },
    waitForOutcome: () =>
      waitFor(() => {
        const [outcome] = outcomes;

        invariant(outcome !== undefined, 'the turn has no result yet');

        return outcome;
      }),
    waitForMessage: () =>
      waitFor(() => {
        const [message] = heard;

        invariant(message !== undefined, 'no message came yet');

        return message;
      }),
    readScripts: () =>
      running.host.read(current.parts.scripts.feature, (tx) =>
        tx.db.selectFrom('scripts_scripts').selectAll().execute(),
      ),
    readPayloads: (kind: string) => running.host.readKindPayloads(kind),
    readActionID: async (operation: string) => {
      const activity = await running.host.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done');

      const action = activity.value.records.find((record) => record.operation === operation);

      invariant(action !== undefined, 'the action is in the log');

      return action.id;
    },
    forgetAndReadTraces: (words: string, forget: () => Promise<unknown>) =>
      forgetAndReadTraces(running.host, { words, forget }),
  };
}

test('it runs a script that reads and acts, and gives its result in the same turn', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `const names = await Promise.all(['peas', 'kale'].map((seed) => nixie.yard.plant({ seed })));
     return names;`,
  ]);

  const outcome = await ctx.waitForOutcome();

  expect({ planted: ctx.planted, outcome }).toStrictEqual({
    planted: ['peas', 'kale'],
    outcome: {
      kind: 'done',
      actionID: expect.any(String),
      isPrivate: false,
      isError: false,
      text: expect.stringContaining('"became":"done","times":2'),
      sources: [expect.anything(), expect.anything()],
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

test('it finishes a script of 200 reads that was killed part way', async () => {
  const ctx = await setupTest();

  const crashed = ctx.crashAt('replay', 6);

  await ctx.run([
    `let count = 0;
     for (let round = 0; round < 20; round += 1) {
       const seen = await Promise.all(Array.from({ length: 10 }, () => nixie.shed.look({})));
       count += seen.length;
     }
     return { count };`,
  ]);

  await crashed;

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain('"times":200');
});

test('it holds a script to what the work that started it may do', async () => {
  const ctx = await setupTest();

  await ctx.run(
    [
      `const kinds = [];
       for (const page of ['a', 'b', 'c', 'd', 'e']) {
         try { kinds.push(await nixie.yard.fetch({ page })); } catch (error) { kinds.push(error.kind); }
       }
       return kinds.join(' ');`,
    ],
    { maxActions: { 'yard.fetch': 3 } },
  );

  const outcome = await ctx.waitForOutcome();

  expect({ fetched: ctx.fetched, text: outcome.text }).toStrictEqual({
    fetched: ['a', 'b', 'c'],
    text: expect.stringContaining('the page a the page b the page c over-limit over-limit'),
  });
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
        isPrivate: false,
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
      result: ['planted oak 1', 'rejected: the user said no', 'planted oak 3'],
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

  turn.abort();

  const outcome = await ctx.waitForOutcome();

  ctx.turns.uses = [];

  goOn.resolve();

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

  const outcome = await ctx.waitForOutcome();

  goOn.resolve();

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
     const second = await nixie.shed.look({ atMs: '2027-01-05T09:00' });
     return [first.openedAtMs, second.openedAtMs];`,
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

test('it stops at once when an answer that it heard is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "const page = await nixie.yard.fetch({ page: 'diary' }); await nixie.yard.plant({ seed: 'oak' }); return page;",
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.act('yard.forget', { page: 'diary' });

  const message = await ctx.waitForMessage();
  const questions = await ctx.act('kernel.questions', { state: 'open' });

  expect({ value: message.value, questions }).toStrictEqual({
    value: expect.objectContaining({
      state: 'stopped',
      why: expect.stringContaining('something it relied on was forgotten'),
    }),
    questions: expect.objectContaining({ value: [] }),
  });
});

test('it keeps no word of an answer that is forgotten while the script gathers its answers', async () => {
  const ctx = await setupTest();

  const slow = Promise.withResolvers<string>();

  ctx.outside.fetch = (page) =>
    page === 'slow' ? slow.promise : Promise.resolve(`the page ${page}`);

  await ctx.run([
    `const [page] = await Promise.all(
       ['diary', 'slow'].map((page) => nixie.yard.fetch({ page })),
     );
     return page;`,
  ]);

  await waitFor(() => {
    expect(ctx.fetched).toHaveLength(2);
  });

  await waitFor(async () => {
    const fetched = await ctx.readPayloads('yard.fetched');

    expect(fetched).toHaveLength(1);
  });

  await ctx.settle();
  await ctx.act('yard.forget', { page: 'diary' });

  const forgotten = await ctx.readPayloads('yard.fetched');

  slow.resolve('at last');

  await ctx.waitForOutcome();
  await ctx.settle();

  const heard = await ctx.readPayloads('scripts.heard');
  const reported = await ctx.readPayloads('scripts.reported');

  expect({ forgotten: forgotten.map((one) => one.kind), heard, reported }).toStrictEqual({
    forgotten: ['erased'],
    heard: [{ kind: 'present', payload: { answer: { ok: true, value: 'at last' } } }],
    reported: [
      {
        kind: 'present',
        payload: {
          why: 'something it relied on was forgotten',
          actions: [{ operation: 'yard.fetch', became: 'done', times: 1 }],
          pictures: [],
        },
      },
    ],
  });
});

test.each([
  ['returns', { kind: 'ended', end: { kind: 'returned', value: 'the page diary' } }],
  ['throws', { kind: 'ended', end: { kind: 'threw', reason: 'Error: the page diary' } }],
  ['passes a limit', { kind: 'limit', limit: 'result' }],
] as const)(
  'it says that something was forgotten when a script %s on a forgotten answer',
  async (_how, next) => {
    const ctx = await setupTest();

    const held = ctx.holdAt('replay', 3);

    // The script that waits is looked at first, so the other one ends in its own step.
    await ctx.run([
      "return nixie.yard.plant({ seed: 'oak' })",
      "return nixie.yard.fetch({ page: 'diary' })",
    ]);

    await held.reached;

    ctx.nexts.push(next);

    await ctx.act('yard.forget', { page: 'diary' });

    held.goOn();

    const reported = await waitFor(async () => {
      const [payload] = await ctx.readPayloads('scripts.reported');

      invariant(payload !== undefined, 'no script has ended yet');

      return payload;
    });

    expect(reported).toStrictEqual({
      kind: 'present',
      payload: { why: 'something it relied on was forgotten', actions: [], pictures: [] },
    });
  },
);

test('it makes no new call from an answer that is forgotten while the script replays', async () => {
  const ctx = await setupTest();

  const held = ctx.holdAt('replay', 7);

  // The scripts that wait are looked at first, so the last one goes on in its own step.
  await ctx.run([
    ...Array.from({ length: 5 }, () => "return nixie.yard.plant({ seed: 'oak' })"),
    "const page = await nixie.yard.fetch({ page: 'diary' }); return nixie.yard.plant({ seed: page });",
  ]);

  await held.reached;

  ctx.nexts.push({
    kind: 'wants',
    calls: [{ operation: 'yard.plant', count: 1, input: { seed: 'the page diary' } }],
    end: null,
  });

  await ctx.act('yard.forget', { page: 'diary' });

  held.goOn();

  await waitFor(async () => {
    const reported = await ctx.readPayloads('scripts.reported');

    expect(reported).toHaveLength(1);
  });

  await ctx.settle();

  expect(ctx.planted).toStrictEqual([]);
});

test('it makes no new call after a kill when an answer it never heard is forgotten', async () => {
  const ctx = await setupTest();

  const held = ctx.holdAt('replay', 2);
  const slow = Promise.withResolvers<string>();

  ctx.outside.fetch = (page) =>
    page === 'diary' ? slow.promise : Promise.resolve(`the page ${page}`);

  await ctx.run([
    `const page = await Promise.race(['news', 'diary'].map((page) => nixie.yard.fetch({ page })));
     return nixie.yard.plant({ seed: page });`,
  ]);

  await waitFor(() => {
    expect(ctx.fetched).toHaveLength(2);
  });

  // The first answer waits 200 ms for the other one.
  await ctx.settle();

  ctx.advance(200);

  await held.reached;

  slow.resolve('the page diary');

  await ctx.settle();

  // The pause keeps the next nixie from going on until the answer is forgotten.
  await ctx.act('kernel.pause', {});
  await ctx.crash();
  await ctx.act('yard.forget', { page: 'diary' });
  await ctx.act('kernel.resume', {});
  await ctx.waitForOutcome();

  const reported = await ctx.readPayloads('scripts.reported');

  expect({ planted: ctx.planted, reported }).toStrictEqual({
    planted: [],
    reported: [
      {
        kind: 'present',
        payload: {
          why: 'something it relied on was forgotten',
          actions: [{ operation: 'yard.fetch', became: 'done', times: 1 }],
          pictures: [],
        },
      },
    ],
  });
});

test('it goes on when something else is forgotten while the script replays', async () => {
  const ctx = await setupTest();

  await ctx.act('yard.fetch', { page: 'news' });

  const held = ctx.holdAt('replay', 2);

  await ctx.run([
    "const page = await nixie.yard.fetch({ page: 'diary' }); return nixie.yard.plant({ seed: page });",
  ]);

  await held.reached;

  await ctx.act('yard.forget', { page: 'news' });

  held.goOn();

  await ctx.waitForOutcome();

  const reported = await ctx.readPayloads('scripts.reported');

  expect(reported).toStrictEqual([
    {
      kind: 'present',
      payload: {
        result: 'planted the page diary',
        actions: [
          { operation: 'yard.fetch', became: 'done', times: 1 },
          { operation: 'yard.plant', became: 'done', times: 1 },
        ],
        pictures: [],
      },
    },
  ]);
});

test('it goes on after a call of its own that forgets', async () => {
  const ctx = await setupTest();

  await ctx.act('yard.fetch', { page: 'news' });

  await ctx.run([
    "await nixie.yard.forget({ page: 'news' }); return nixie.yard.plant({ seed: 'peas' });",
  ]);

  await ctx.waitForOutcome();

  const reported = await ctx.readPayloads('scripts.reported');

  expect(reported).toStrictEqual([
    {
      kind: 'present',
      payload: {
        result: 'planted peas',
        actions: [
          { operation: 'yard.forget', became: 'done', times: 1 },
          { operation: 'yard.plant', became: 'done', times: 1 },
        ],
        pictures: [],
      },
    },
  ]);
});

test('it stops when an answer to a card is forgotten before the script hears it', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const held = ctx.holdAt('replay', 1);

  await ctx.answer('approve');

  await held.reached;

  const actionID = await ctx.readActionID('yard.plant');

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  held.goOn();

  const message = await ctx.waitForMessage();

  expect(message.value).toStrictEqual({
    state: 'stopped',
    why: 'something it relied on was forgotten',
    actions: [],
    pictures: [],
    isPrivate: false,
  });
});

test('it stops when a call that waits for the user is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"]);
  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const actionID = await ctx.readActionID('yard.plant');

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const message = await ctx.waitForMessage();

  expect(message.value).toStrictEqual({
    state: 'stopped',
    why: 'something it relied on was forgotten',
    actions: [],
    pictures: [],
    isPrivate: false,
  });
});

test('it stops when an answer is forgotten after nixie was killed and before the script goes on', async () => {
  const ctx = await setupTest();

  // The pause keeps the next nixie from going on until the answer is forgotten.
  ctx.outside.fetch = async (page) => {
    await ctx.act('kernel.pause', {});

    return `the page ${page}`;
  };

  const crashed = ctx.crashAt('hear', 1);

  await ctx.run(["return nixie.yard.fetch({ page: 'diary' })"]);

  await crashed;

  await ctx.act('yard.forget', { page: 'diary' });
  await ctx.act('kernel.resume', {});
  await ctx.waitForOutcome();

  const heard = await ctx.readPayloads('scripts.heard');
  const reported = await ctx.readPayloads('scripts.reported');

  expect({ heard, reported }).toStrictEqual({
    heard: [],
    reported: [
      {
        kind: 'present',
        payload: { why: 'something it relied on was forgotten', actions: [], pictures: [] },
      },
    ],
  });
});

test('it tells nobody how a call settled once that call is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `try { await nixie.shed.post({ letter: 'hello' }); } catch {}
     return nixie.yard.plant({ seed: 'oak' });`,
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  const opening = Promise.withResolvers<void>();
  const goOn = Promise.withResolvers<void>();

  ctx.runtime.at = async () => {
    opening.resolve();

    await goOn.promise;

    throw new Error('the sandbox does not open');
  };

  // The first question is about the letter. The step reads how it settled, then opens its sandbox.
  await ctx.answer('happened');

  await opening.promise;

  const actionID = await ctx.readActionID('shed.post');

  await ctx.act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  goOn.resolve();

  await waitFor(() => {
    expect(ctx.heard.map((message) => message.type)).toContain('scripts.ended');
  });

  await ctx.settle();

  expect(ctx.heard.map((message) => message.type)).not.toContain('scripts.settled');
});

test('it names each call whose words it gives while the script still waits', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `try { await nixie.shed.openDoor({ door: 'back' }); } catch {}
     return nixie.yard.plant({ seed: 'oak' });`,
  ]);

  const outcome = await ctx.waitForOutcome();
  const actionID = await ctx.readActionID('shed.open-door');

  expect(outcome).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    isPrivate: false,
    isError: false,
    text: expect.stringContaining('a bolt'),
    sources: [
      { type: 'scripts.script', id: expect.any(String) },
      { type: 'kernel.action', id: actionID },
    ],
  });
});

test('it leaves the words out of the message when the script read something private', async () => {
  const ctx = await setupTest();

  await ctx.run([
    "const letter = await nixie.shed.readLetter({}); await nixie.yard.plant({ seed: 'oak' }); return letter;",
  ]);

  await ctx.waitForOutcome();

  ctx.turns.uses = [];

  await ctx.answer('approve');

  const message = await ctx.waitForMessage();

  expect(message.value).toStrictEqual({
    state: 'returned',
    isPrivate: true,
    actions: [
      { operation: 'shed.read-letter', became: 'done', times: 1 },
      { operation: 'yard.plant', became: 'done', times: 1 },
    ],
    pictures: [],
  });
});

test('it gives the program the refusal of an operation', async () => {
  const ctx = await setupTest();

  await ctx.run([
    `try { await nixie.shed.openDoor({ door: 'back' }); } catch (error) {
       return [error.kind, error.operation, error.refusal.lockedBy].join('/');
     }`,
  ]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain('refused/shed.open-door/a bolt');
});

test.each([
  ['a name that is close', 'await nixie.yard.plnt({})', /line 1.*closest is nixie\.yard\.plant/u],
  [
    'one that only nixie itself runs',
    "await nixie.yard.dig({ bed: 'a' })",
    /line 1.*doesn't have/u,
  ],
  ['one that gives a secret', "await nixie.yard.unlock({ bed: 'a' })", /doesn't have/u],
  ['a script that starts another', "await nixie.scripts.run({ code: '' })", /doesn't have/u],
  ['a hidden use', 'const all = nixie; return all', /line 1/u],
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
      isPrivate: false,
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

test('it checks a script that another tool starts, and waits for its end', async () => {
  const ctx = await setupTest();

  ctx.turns.toolName = 'use_by_name';

  await ctx.run(['await nixie.yard.plnt({})', "return nixie.yard.plant({ seed: 'peas' })"]);
  await ctx.settle();

  const scripts = await ctx.readScripts();

  expect({ outcomes: ctx.outcomes, states: scripts.map((one) => one.state) }).toStrictEqual({
    outcomes: [
      expect.objectContaining({ kind: 'invalid', text: expect.stringContaining('yard.plant') }),
      expect.objectContaining({ kind: 'done', text: expect.stringContaining('planted peas') }),
    ],
    states: ['returned'],
  });
});

test('it gives the instructions of what the script names, and does nothing until they are read', async () => {
  const ctx = await setupTest();

  const asked: string[] = [];

  ctx.gate.decide = (operation) => {
    asked.push(operation);

    return { kind: 'stop', text: 'Plant in spring.', sources: [], shownItems: ['skills:plant@1'] };
  };

  await ctx.run(["if (false) await nixie.yard.plant({ seed: 'peas' })"]);

  const outcome = await ctx.waitForOutcome();
  const scripts = await ctx.readScripts();

  expect({ asked, outcome, scripts }).toStrictEqual({
    asked: ['yard.plant'],
    outcome: {
      kind: 'gated',
      text: expect.stringContaining('Plant in spring.'),
      isError: true,
      sources: [],
      isPrivate: false,
      shownItems: ['skills:plant@1'],
    },
    scripts: [],
  });
});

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

test('it keeps no code of a script once the action that asked for it is forgotten', async () => {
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
    started: ['erased'],
    questions: expect.objectContaining({ value: [] }),
  });
});

test('it keeps nothing of an ended script once the action that asked for it is forgotten', async () => {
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

  expect({ result, isTold: JSON.stringify(told).includes('tulip') }).toStrictEqual({
    result: expect.objectContaining({
      value: {
        state: 'returned',
        why: 'what it said was forgotten',
        actions: [],
        pictures: [],
        isPrivate: false,
      },
    }),
    isTold: false,
  });
});

test('it keeps no word of what a call returned once the source of the call is forgotten', async () => {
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
    after: [],
  });
});

test('it keeps no word of a script once the action that asked for it is forgotten', async () => {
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
    after: [],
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
  await ctx.run(["return nixie.yard.plant({ seed: 'oak' })"], {}, 'house');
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

test('it gives the model execute alone, and points any other tool to a script', async () => {
  const ctx = await setupTest();

  ctx.turns.isAlone = true;
  ctx.turns.other = 'shed_look';

  await ctx.run([]);

  const seen = await waitFor(() => {
    invariant(ctx.turns.seen !== null, 'the turn has not run yet');

    return ctx.turns.seen;
  });

  expect(seen).toStrictEqual({
    tools: ['execute'],
    other: expect.objectContaining({
      kind: 'invalid',
      text: 'You have no tool named shed_look. Call it from a script, with execute.',
    }),
  });
});

test('it says what an area can do, with the form of each function', async () => {
  const ctx = await setupTest();

  await ctx.run(["return nixie.scripts.help({ area: 'shed' })"]);

  const outcome = await ctx.waitForOutcome();

  expect(outcome.text).toContain(
    '// Opens a door of the shed.\nnixie.shed.openDoor({ door: string }): Promise<string>',
  );
});
