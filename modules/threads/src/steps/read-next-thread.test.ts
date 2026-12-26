import { expect, test } from 'bun:test';
import type { Actor, SubjectRef, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildScript, buildYard } from '../test-utils/index.ts';
import type { BenchScope, DeskModel, DeskScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { Step, StepEnd } from '../types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const script: {
    model: DeskModel;
    asked: number;

    // Runs inside each step of the bench, before it takes anything, and says how the step ends.
    during: (step: Step<BenchScope>) => Promise<StepEnd | void>;

    // Whether the bench begins a run for a thread that wakes between runs.
    beginsRuns: boolean;
  } = {
    model: buildScript({}),
    asked: 0,
    during: () => Promise.resolve(),
    beginsRuns: false,
  };

  // The threads of the bench, which steps through a pause of all of nixie, as each step began.
  const benchStepped: string[] = [];

  // Whether each step of the bench began interrupted, and the run it was for.
  const benchHeard: { isInterrupted: boolean; runID: string | null }[] = [];

  const desk = buildDesk({
    model: (transcript, signal) => {
      script.asked += 1;

      return script.model(transcript, signal);
    },
  });

  const bench = buildBench({
    runsWhileHeld: true,
    runStep: async (step) => {
      benchStepped.push(step.thread.id);

      benchHeard.push({
        isInterrupted: step.interrupted.aborted,
        runID: step.thread.run?.id ?? null,
      });

      const end = await script.during(step);

      // As a turn does, a step that is interrupted leaves what waits to the next one.
      if (!step.interrupted.aborted) {
        const unread = await step.unread();

        await step.commit((tx) => tx.take(unread));
      }

      return end;
    },
    onWoken: async (tx, threadID) => {
      if (script.beginsRuns) {
        await bench.work.begin(tx.wired, threadID, { run: { type: 'bench.job', id: 'run-1' } });
      }
    },
  });

  const yard = buildYard({
    dig: (bed) => Promise.resolve(`dug ${bed}`),
    fetch: (page) => Promise.resolve(`page ${page}`),
    plant: () => {},
  });

  const service = threads.create({
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => ['yard.dig', 'yard.fetch', 'yard.plant'],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
  });

  const host = await startTestHost({
    features: [desk.feature, bench.feature, yard],
    services: [service],
    actors: [user, assistant],
    workers: 'running',
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    host.write(desk.feature, work);

  return {
    script,
    benchStepped,
    benchHeard,
    interruptBench: (id: string) =>
      host.write(bench.feature, (tx) => bench.work.interrupt(tx.wired, id)),
    clock: host.clock,
    waitForQuiet,
    openDesk: (id: string) => inDesk((tx) => desk.work.open(tx.wired, { id, cause: [] })),
    openBench: (id: string) =>
      host.write(bench.feature, (tx) =>
        bench.work.open(tx.wired, { id, cause: [{ type: 'bench.job', id }] }),
      ),
    begin: (id: string, runID: string) =>
      inDesk((tx) => desk.work.begin(tx.wired, id, { run: { type: 'desk.run', id: runID } })),
    holdRun: (runID: string) => inDesk((tx) => tx.hold({ type: 'desk.run', id: runID }, 'limit')),
    releaseRun: (runID: string) =>
      inDesk((tx) => tx.release({ type: 'desk.run', id: runID }, 'limit')),
    holdJob: (jobID: string) =>
      host.write(bench.feature, (tx) => tx.hold({ type: 'bench.job', id: jobID }, 'limit')),
    tell: (threadID: string, words: string) =>
      inDesk((tx) =>
        desk.messages.deliver(tx.wired, threadID, 'text', {
          key: words,
          value: { text: words },
          copies: [],
          wake: true,
        }),
      ),
    act: (operation: string, input: object) => host.capability().actByName(operation, input),
    pause: (only?: SubjectRef) => {
      const input = only === undefined ? {} : { only };

      return host.capability().actByName('kernel.pause', input);
    },
    resume: (only?: SubjectRef) => {
      const input = only === undefined ? {} : { only };

      return host.capability().actByName('kernel.resume', input);
    },
    readTranscript: (threadID: string) =>
      host.read(desk.feature, (tx) => desk.readTranscript(tx, threadID)),
  };
}

test('it takes messages for a paused thread and hears them once it is resumed', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.tell('home', 'water the peas');
  await ctx.waitForQuiet();

  const before = await ctx.readTranscript('home');

  await ctx.resume({ type: 'threads.thread', id: 'home' });
  await ctx.waitForQuiet();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});

test('it runs other threads while one is paused', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('greenhouse');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.tell('home', 'water the peas');
  await ctx.tell('greenhouse', 'open the vents');
  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('greenhouse');

  expect(transcript[0]).toBe('heard: open the vents');
});

test('it ends the turn that was running when the pause landed, and starts no other', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('greenhouse');
  await ctx.tell('home', 'water the peas');

  ctx.script.model = async () => {
    await ctx.pause({ type: 'threads.thread', id: 'home' });
    await ctx.tell('greenhouse', 'open the vents');

    ctx.script.model = buildScript({});

    return { text: 'The peas are watered.' };
  };

  await ctx.waitForQuiet();
  await ctx.tell('home', 'and the beans');

  const asked = ctx.script.asked;

  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('home');

  expect({ transcript, asked: ctx.script.asked }).toStrictEqual({
    transcript: ['heard: water the peas', 'The peas are watered.'],
    asked,
  });
});

test('it keeps a limit on a run standing when the user resumes the thread', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.begin('home', 'run-1');
  await ctx.holdRun('run-1');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.tell('home', 'water the peas');
  await ctx.resume({ type: 'threads.thread', id: 'home' });
  await ctx.waitForQuiet();

  const before = await ctx.readTranscript('home');

  await ctx.releaseRun('run-1');
  await ctx.waitForQuiet();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});

test('it steps only the thread let through while nixie is paused', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('greenhouse');
  await ctx.pause();
  await ctx.tell('home', 'water the peas');
  await ctx.tell('greenhouse', 'open the vents');
  await ctx.resume({ type: 'threads.thread', id: 'greenhouse' });
  await ctx.waitForQuiet();

  const home = await ctx.readTranscript('home');
  const greenhouse = await ctx.readTranscript('greenhouse');

  expect({ home, heard: greenhouse[0] }).toStrictEqual({
    home: [],
    heard: 'heard: open the vents',
  });
});

test('it keeps no pass for a resumed thread, so the next pause of everything holds it too', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause();
  await ctx.resume({ type: 'threads.thread', id: 'home' });
  await ctx.resume();
  await ctx.pause();
  await ctx.tell('home', 'water the peas');
  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([]);
});

test.each(['kernel.pause', 'kernel.resume'])(
  'it refuses %s for a thread that nixie does not know',
  async (operation) => {
    const ctx = await setupTest();
    const refused = await ctx.act(operation, { only: { type: 'threads.thread', id: 'hom' } });

    expect(refused).toMatchObject({
      kind: 'refused',
      sentence: "nixie knows no threads.thread hom, so it can't pause or resume it.",
    });
  },
);

test("it starts no step of a task's thread while nixie is paused, and steps the conversation's", async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.openBench('chat');
  await ctx.pause();
  await ctx.tell('task', 'plant peas');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();
  await ctx.waitForQuiet();

  const task = await ctx.readTranscript('task');

  expect({ task, stepped: ctx.benchStepped }).toStrictEqual({ task: [], stepped: ['chat'] });
});

test('it goes on with a step under way of a runner that steps through a pause, and lets it hear what comes', async () => {
  const ctx = await setupTest();

  const heard: { isStopped: boolean; count: number }[] = [];

  ctx.script.during = async (step) => {
    await ctx.pause();
    await ctx.tell('chat', 'and the peas');

    const unread = await step.unread();

    await step.commit((tx) => tx.hear({ text: 'Water the beans.' }));

    heard.push({ isStopped: step.stopped.aborted, count: unread.length });
  };

  await ctx.openBench('chat');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();
  await ctx.waitForQuiet();

  expect(heard).toStrictEqual([{ isStopped: false, count: 2 }]);
});

test('it keeps a thread paused on its own held once nixie resumes', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.pause();
  await ctx.tell('home', 'water the peas');
  await ctx.resume();
  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([]);
});

test('it keeps a limit on a run standing for a thread let through while nixie is paused', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.begin('home', 'run-1');
  await ctx.pause();
  await ctx.holdRun('run-1');
  await ctx.tell('home', 'water the peas');
  await ctx.resume({ type: 'threads.thread', id: 'home' });
  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([]);
});

test('it keeps a hold on its cause for a runner that steps through a pause of all of nixie, though the hold came after the pause', async () => {
  const ctx = await setupTest();

  await ctx.openBench('chat');
  await ctx.pause();

  ctx.clock.advance(1000);

  await ctx.holdJob('chat');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();

  expect(ctx.benchStepped).toStrictEqual([]);
});

test('it steps a thread that a pause of all of nixie held once nixie resumes', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause();
  await ctx.tell('home', 'water the peas');
  await ctx.waitForQuiet();

  const before = await ctx.readTranscript('home');

  await ctx.resume();
  await ctx.waitForQuiet();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});

test('it steps a paused thread once to end the turn that you interrupt, and leaves what waits until you resume it', async () => {
  const ctx = await setupTest();

  // The first step waits to try again.
  ctx.script.during = () => {
    ctx.script.during = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true });
  };

  await ctx.openBench('chat');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();
  await ctx.pause({ type: 'threads.thread', id: 'chat' });
  await ctx.interruptBench('chat');
  await ctx.tell('chat', 'and the peas');
  await ctx.waitForQuiet();

  ctx.clock.advance(120_000);

  await ctx.waitForQuiet();

  const whilePaused = [...ctx.benchHeard];

  await ctx.resume({ type: 'threads.thread', id: 'chat' });
  await ctx.waitForQuiet();

  expect({ whilePaused, after: ctx.benchHeard.slice(whilePaused.length) }).toStrictEqual({
    whilePaused: [
      { isInterrupted: false, runID: null },
      { isInterrupted: true, runID: null },
    ],
    after: [{ isInterrupted: false, runID: null }],
  });
});

test('it keeps the wait of a paused thread that nobody interrupted, and goes on with its turn once resumed', async () => {
  const ctx = await setupTest();

  ctx.script.during = () => {
    ctx.script.during = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000, isTurnOpen: true });
  };

  await ctx.openBench('chat');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();
  await ctx.pause({ type: 'threads.thread', id: 'chat' });

  ctx.clock.advance(120_000);

  await ctx.waitForQuiet();

  const whilePaused = ctx.benchHeard.length;

  await ctx.resume({ type: 'threads.thread', id: 'chat' });
  await ctx.waitForQuiet();

  expect({ whilePaused, heard: ctx.benchHeard }).toStrictEqual({
    whilePaused: 1,
    heard: [
      { isInterrupted: false, runID: null },
      { isInterrupted: false, runID: null },
    ],
  });
});

test('it begins no run for a paused thread that you interrupt between runs', async () => {
  const ctx = await setupTest();

  ctx.script.during = () => {
    ctx.script.during = () => Promise.resolve();

    return Promise.resolve({ nextAtMs: ctx.clock.now() + 60_000 });
  };

  await ctx.openBench('chat');
  await ctx.tell('chat', 'hello');
  await ctx.waitForQuiet();

  ctx.script.beginsRuns = true;

  await ctx.pause({ type: 'threads.thread', id: 'chat' });
  await ctx.interruptBench('chat');
  await ctx.waitForQuiet();

  expect(ctx.benchHeard).toStrictEqual([
    { isInterrupted: false, runID: null },
    { isInterrupted: true, runID: null },
  ]);
});

test('it steps a thread once the hold on its run is released', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.begin('home', 'run-1');
  await ctx.holdRun('run-1');
  await ctx.tell('home', 'water the peas');
  await ctx.waitForQuiet();

  const before = await ctx.readTranscript('home');

  await ctx.releaseRun('run-1');
  await ctx.waitForQuiet();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});
