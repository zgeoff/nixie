import { expect, test } from 'bun:test';
import type { Actor, SubjectRef, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { buildBench, buildDesk, buildScript, buildYard } from '../test-utils/index.ts';
import type { DeskModel, DeskScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest(workers: 'running' | 'manual' = 'manual') {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const script: { model: DeskModel; asked: number } = { model: buildScript({}), asked: 0 };

  // The threads of the bench, which steps through a pause of all of nixie, as each step began.
  const benchStepped: string[] = [];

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

      const unread = await step.unread();

      await step.commit((tx) => tx.take(unread));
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
    workers,
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    host.write(desk.feature, work);

  return {
    script,
    benchStepped,
    clock: host.clock,
    waitForQuiet,
    openDesk: (id: string) => inDesk((tx) => desk.work.open(tx.wired, { id, name: id, cause: [] })),
    openBench: (id: string) =>
      host.write(bench.feature, (tx) =>
        bench.work.open(tx.wired, { id, name: id, cause: [{ type: 'bench.job', id }] }),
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
    runDesk: () => host.runWorker('threads.desk-1'),
    runBench: () => host.runWorker('threads.bench-1'),
    readTranscript: (threadID: string) =>
      host.read(desk.feature, (tx) => desk.readTranscript(tx, threadID)),
  };
}

test('it takes messages for a paused thread and hears them once it is resumed', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.tell('home', 'water the peas');
  await ctx.runDesk();

  const before = await ctx.readTranscript('home');

  await ctx.resume({ type: 'threads.thread', id: 'home' });
  await ctx.runDesk();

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
  await ctx.runDesk();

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

  await ctx.runDesk();
  await ctx.tell('home', 'and the beans');

  const asked = ctx.script.asked;

  await ctx.runDesk();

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
  await ctx.runDesk();

  const before = await ctx.readTranscript('home');

  await ctx.releaseRun('run-1');
  await ctx.runDesk();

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
  await ctx.runDesk();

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
  await ctx.runDesk();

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
  await ctx.runDesk();
  await ctx.runBench();

  const task = await ctx.readTranscript('task');

  expect({ task, stepped: ctx.benchStepped }).toStrictEqual({ task: [], stepped: ['chat'] });
});

test('it keeps a thread paused on its own held once nixie resumes', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.pause({ type: 'threads.thread', id: 'home' });
  await ctx.pause();
  await ctx.tell('home', 'water the peas');
  await ctx.resume();
  await ctx.runDesk();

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
  await ctx.runDesk();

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
  await ctx.runBench();

  expect(ctx.benchStepped).toStrictEqual([]);
});

test('it steps a thread that a pause of all of nixie held once nixie resumes', async () => {
  const ctx = await setupTest('running');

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

test('it steps a thread once the hold on its run is released', async () => {
  const ctx = await setupTest('running');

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
