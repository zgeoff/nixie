import { expect, test } from 'bun:test';
import type { Actor, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildScript } from '../test-utils/build-script.ts';
import { buildDesk, buildYard } from '../test-utils/index.ts';
import type { DeskModel, DeskScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const script: { model: DeskModel; asked: number } = { model: buildScript({}), asked: 0 };
  const fetches: string[] = [];

  const desk = buildDesk({
    model: (transcript, signal) => {
      script.asked += 1;

      return script.model(transcript, signal);
    },
  });

  const yard = buildYard({
    dig: (bed) => Promise.resolve(`dug ${bed}`),
    fetch: (page) => {
      fetches.push(page);

      return Promise.resolve(`page ${page}`);
    },
  });

  const service = threads({
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => ['yard.dig', 'yard.fetch', 'yard.plant'],
    exchange: { limit: 4, tells: 'home' },
  });

  const host = await startTestHost({
    features: [desk.feature, yard],
    services: [service],
    actors: [user, assistant],
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    host.write(desk.feature, work);

  for (const id of ['home', 'greenhouse']) {
    await inDesk((tx) => desk.work.open(tx.wired, { id, name: id, cause: [] }));
  }

  return {
    script,
    fetches,
    clock: host.clock,
    inDesk,
    begin: (id: string, run: string) => inDesk((tx) => desk.begin(tx.wired, id, run)),
    tell: (threadID: string, words: string) =>
      inDesk((tx) =>
        desk.threads.deliver(tx.wired, threadID, 'text', {
          key: words,
          value: { text: words, files: [] },
          copies: [],
          wake: true,
        }),
      ),
    act: async (operation: string, input: object) => {
      const result = await host.capability().actUnchecked(operation, input);

      return result.kind;
    },
    actWhole: (operation: string, input: object) =>
      host.capability().actUnchecked(operation, input),
    runDesk: () => host.runWorker('threads.desk-1'),
    readTranscript: (threadID: string) =>
      host.read(desk.feature, (tx) => desk.readTranscript(tx, threadID)),
  };
}

test('it takes messages for a paused thread and hears them once it is resumed', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.tell('home', 'water the peas');
  await ctx.runDesk();

  const before = await ctx.readTranscript('home');

  await ctx.act('kernel.resume', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.runDesk();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});

test('it runs other threads while one is paused', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.tell('home', 'water the peas');
  await ctx.tell('greenhouse', 'open the vents');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('greenhouse');

  expect(transcript[0]).toBe('heard: open the vents');
});

test('it ends the turn that was running when the pause landed, and starts no other', async () => {
  const ctx = await setupTest();

  await ctx.tell('home', 'water the peas');

  ctx.script.model = async () => {
    await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'home' } });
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

  await ctx.begin('home', 'run-1');
  await ctx.inDesk((tx) => tx.hold({ type: 'desk.run', id: 'run-1' }, 'limit'));
  await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.tell('home', 'water the peas');
  await ctx.act('kernel.resume', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.runDesk();

  const before = await ctx.readTranscript('home');

  await ctx.inDesk((tx) => tx.release({ type: 'desk.run', id: 'run-1' }, 'limit'));
  await ctx.runDesk();

  const after = await ctx.readTranscript('home');

  expect({ before, heard: after[0] }).toStrictEqual({ before: [], heard: 'heard: water the peas' });
});

test('it steps only the thread let through while nixie is paused', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', {});
  await ctx.tell('home', 'water the peas');
  await ctx.tell('greenhouse', 'open the vents');
  await ctx.act('kernel.resume', { only: { type: 'threads.thread', id: 'greenhouse' } });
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

  await ctx.act('kernel.pause', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.act('kernel.resume', { only: { type: 'threads.thread', id: 'home' } });
  await ctx.act('kernel.pause', {});
  await ctx.tell('home', 'water the peas');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([]);
});

test.each(['kernel.pause', 'kernel.resume'])(
  'it refuses %s for a thread that nixie does not know',
  async (operation) => {
    const ctx = await setupTest();
    const refused = await ctx.actWhole(operation, { only: { type: 'threads.thread', id: 'hom' } });

    expect(refused).toMatchObject({
      kind: 'refused',
      sentence: "Nixie knows no threads.thread hom, so it can't pause or resume it.",
    });
  },
);
