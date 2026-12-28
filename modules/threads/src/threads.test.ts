import { expect, expectTypeOf, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { defineFeature } from '@heynixie/kernel';
import type { Actor, Ruling, SubjectID, SubjectRef, WriteTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import type { FindActor } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { RecordQuery } from './record/types.ts';
import type { ThreadsOptions } from './service/types.ts';
import { readThreadRow } from './state/read-thread-row.ts';
import { StepOverError } from './steps/step-over-error.ts';
import { note } from './test-utils/build-desk.ts';
import { buildScript } from './test-utils/build-script.ts';
import { buildBench, buildCrew, buildDesk, buildYard, waitForAbort } from './test-utils/index.ts';
import type {
  BenchOptions,
  BenchScope,
  DeskModel,
  DeskOptions,
  DeskScope,
  YardOutside,
} from './test-utils/index.ts';
import { threads } from './threads.ts';
import type {
  Message,
  MessageTypes,
  NewRun,
  ReservedReply,
  Shown,
  Step,
  StepTx,
  ThreadState,
  ThreadsTables,
} from './types.ts';

async function setupTest(
  workers: 'running' | 'manual' = 'manual',
  wakeTimes: ThreadsOptions['wakeLimit']['times'] = 4,
  stepActor: ThreadsOptions['actorID'] = 'assistant',
) {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const screen: Actor = { id: 'screen', label: 'Wall screen' };
  const scout: Actor = { id: 'scout', label: 'Scout' };

  const outside: Omit<YardOutside, 'plant'> & {
    digs: string[];
    fetches: string[];
    plants: string[];
  } = {
    digs: [],
    fetches: [],
    plants: [],
    dig: (bed) => Promise.resolve(`dug ${bed}`),
    fetch: (page) => Promise.resolve(`page ${page}`),
  };

  const session: { calls: string[]; spawnKeys: string[]; spawn: () => Promise<string> } = {
    calls: [],

    // The key of each request to start a session, by which the service tells a repeat.
    spawnKeys: [],
    spawn: () => Promise.resolve('session-1'),
  };

  const script: {
    model: DeskModel;
    heard: (readonly string[])[];
    taken: Message[];
    turnEnded?: DeskOptions['turnEnded'];
    onWoken?: DeskOptions['onWoken'];
    at?: DeskOptions['at'];
    bench: NonNullable<BenchOptions['runStep']>;
    benchWoken?: BenchOptions['onWoken'];
  } = { model: buildScript({}), heard: [], taken: [], bench: () => Promise.resolve() };

  const allow: Ruling = { kind: 'allow', reason: { text: 'fine', credits: [] } };

  const rulings = new Map<string, Ruling>();

  // An agent added beside the installed actors. All its work ends with the job named for it.
  const findActor: FindActor = (actorID) =>
    actorID === scout.id
      ? { state: 'active', actor: scout, lifetime: { type: 'bench.job', id: scout.id } }
      : { state: 'missing' };

  // Runs at each named moment of a step, and in-attempt once a send has reached outside nixie.
  const at = (moment: string) => script.at?.(moment) ?? Promise.resolve();

  const buildAll = () => {
    const desk = buildDesk({
      model: (transcript, signal) => {
        script.heard.push(transcript);

        return script.model(transcript, signal);
      },
      turnEnded: (tx, end) => script.turnEnded?.(tx, end) ?? Promise.resolve(),
      onWoken: (tx, threadID) => script.onWoken?.(tx, threadID) ?? Promise.resolve(),
      at,
      onTaken: (message) => {
        script.taken.push(message);
      },
    });

    const crew = buildCrew(
      {
        spawn: async (brief, key) => {
          session.calls.push(`spawn ${brief}`);
          session.spawnKeys.push(key);

          await at('in-attempt');

          return session.spawn();
        },
        note: (_session, words) => {
          session.calls.push(`note ${words}`);

          return Promise.resolve();
        },
        end: (ended) => {
          session.calls.push(`end ${ended}`);

          return Promise.resolve();
        },
      },
      at,
    );

    const yard = buildYard({
      dig: (bed, signal) => {
        outside.digs.push(bed);

        return outside.dig(bed, signal);
      },
      fetch: async (page, signal) => {
        outside.fetches.push(page);

        await at('in-attempt');

        return outside.fetch(page, signal);
      },
      plant: (seed) => {
        outside.plants.push(seed);
      },
    });

    const bench = buildBench({
      at,
      runStep: (step) => script.bench(step),
      onWoken: (tx, threadID) => script.benchWoken?.(tx, threadID) ?? Promise.resolve(),
    });

    const service = threads.create({
      actorID: stepActor,
      userID: user.id,
      operationsFor: (kind) =>
        match(kind)
          .with('crew', () => ['crew.spawn', 'crew.note', 'crew.end'])
          .with('desk', () => [
            'yard.dig',
            'yard.fetch',
            'yard.plant',
            'yard.unlock',
            'yard.measure',
          ])
          .otherwise(() => ['yard.dig', 'yard.fetch', 'yard.plant', 'yard.unlock']),
      isKindNamed: () => true,
      wakeLimit: { times: wakeTimes, tells: 'home' },
    });

    return { desk, crew, yard, bench, service };
  };

  const current = { parts: buildAll() };

  const listFeatures = () => [
    current.parts.desk.feature,
    current.parts.crew.feature,
    current.parts.bench.feature,
    current.parts.yard,
  ];

  const first = await startTestHost({
    features: listFeatures(),
    services: [current.parts.service],
    actors: [user, assistant, screen],
    findActor,
    workers,
    policy: (_wired, input) => {
      const ruling = input.check.kind === 'new' ? rulings.get(input.operation) : undefined;

      return Promise.resolve(ruling ?? allow);
    },
    outbox: (wired, notice) => current.parts.service.outbox(wired, notice),
  });

  const running = { host: first };
  const crashed = { next: Promise.withResolvers<null>() };

  const crash = (): Promise<never> => {
    current.parts = buildAll();

    const start = async () => {
      running.host = await running.host.crash(listFeatures(), [current.parts.service]);

      return null;
    };

    crashed.next.resolve(start());

    // The crashed host's own work never goes on.
    return new Promise(() => {});
  };

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    running.host.write(current.parts.desk.feature, work);

  const tell = (threadID: string, words: string, more: object = {}) =>
    inDesk((tx) =>
      current.parts.desk.messages.deliver(tx.wired, threadID, 'text', {
        key: words,
        value: { text: words },

        wake: true,
        ...more,
      }),
    );

  const readOpenQuestions = async () => {
    const result = await running.host.capability().act('kernel.questions', { state: 'open' });

    return result.kind === 'done' ? result.value : [];
  };

  const answer = async (choice: 'approve' | 'reject') => {
    const [question] = await readOpenQuestions();

    if (question?.description.kind !== 'drawn') {
      throw new Error('no question is open');
    }

    return running.host.capability().act('kernel.answer', {
      questionID: question.id,
      choice,
      seenDescriptionVersion: question.description.version,
    });
  };

  return {
    outside,
    session,
    script,
    askAbout: (operation: string) => {
      rulings.set(operation, { kind: 'ask', reason: { text: 'check first', credits: [] } });
    },
    crash,

    // Crashes nixie the first time a step or a send reaches the moment.
    crashAt: (moment: string) => {
      script.at = (reached) => {
        if (reached !== moment) {
          return Promise.resolve();
        }

        delete script.at;

        return crash();
      };
    },

    // Returns once nixie has crashed and the next one is up.
    waitForCrash: async () => {
      await crashed.next.promise;

      crashed.next = Promise.withResolvers();

      await waitForQuiet();
    },
    waitForSends: () =>
      waitFor(() => {
        expect(session.calls).not.toStrictEqual([]);
      }),
    clock: first.clock,
    parts: () => current.parts,
    inDesk,
    tell,
    act: (operation: string, input: unknown) =>
      running.host.capability().actByName(operation, input),

    // Posts as one actor, from one session, as a client does.
    postAs: (actorID: string, words: string, sessionID: string, threadID = 'home') => {
      const actor = actorID === user.id ? user : screen;

      return running.host.host
        .capability(actor, ['desk.post'], { cause: [{ type: 'desk.session', id: sessionID }] })
        .act('desk.post', { threadID, words });
    },
    readActivity: async () => {
      const page = await running.host.capability().act('kernel.activity', {});

      return page.kind === 'done' ? page.value.records : [];
    },
    holdThread: (threadID: string) =>
      running.host.write(current.parts.service.owner, (tx) =>
        tx.hold({ type: 'threads.thread', id: threadID }, 'the user is reading it'),
      ),
    openDesk: (id: string, startedBy?: string) =>
      inDesk((tx) =>
        current.parts.desk.work.open(tx.wired, {
          id,
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        }),
      ),
    finishDesk: (id: string, leave: ThreadState) =>
      inDesk((tx) => current.parts.desk.work.finish(tx.wired, id, { leave })),
    beginDesk: (id: string, run: Omit<NewRun, 'run'> & { readonly runID: string }) =>
      inDesk((tx) =>
        current.parts.desk.work.begin(tx.wired, id, {
          ...run,
          run: { type: 'desk.run', id: run.runID },
        }),
      ),
    stopDesk: (id: string, leave: ThreadState) =>
      inDesk((tx) => current.parts.desk.work.stop(tx.wired, id, { leave })),
    interruptDesk: (id: string) => inDesk((tx) => current.parts.desk.work.interrupt(tx.wired, id)),
    readThread: (id: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.messages.readThread(tx.wired, id),
      ),
    readAllowed: (id: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.work.readAllowed(tx.wired, id),
      ),

    // A crew thread runs one job, which is its run.
    openCrew: (id: string) =>
      running.host.write(current.parts.crew.feature, async (tx) => {
        await current.parts.crew.work.open(tx.wired, {
          id,
          cause: [],
          startedBy: 'home',
        });

        await current.parts.crew.work.begin(tx.wired, id, { run: { type: 'crew.run', id } });
      }),
    stopCrew: (id: string) =>
      running.host.write(current.parts.crew.feature, (tx) =>
        current.parts.crew.work.stop(tx.wired, id, { leave: 'open' }),
      ),
    readCrewThread: (id: string) =>
      running.host.read(current.parts.crew.feature, (tx) =>
        current.parts.crew.messages.readThread(tx.wired, id),
      ),

    // The actions that sent the messages of a thread, oldest first.
    readSendingActions: (threadID: string) =>
      running.host.read(current.parts.service.owner, async (tx) => {
        const rows = await tx.db
          .selectFrom('threads_messages')
          .select('from_action_id')
          .where('thread_id', '=', threadID)
          .orderBy('seq')
          .execute();

        return rows.map(
          (row: Pick<ThreadsTables['threads_messages'], 'from_action_id'>) => row.from_action_id,
        );
      }),

    // How many messages the thread has still to hear, those held for a step to repeat its call included.
    countLate: (threadID: string) =>
      running.host.read(current.parts.service.owner, async (tx) => {
        const rows = await tx.db
          .selectFrom('threads_messages')
          .select('message_id')
          .where('thread_id', '=', threadID)
          .where('state', 'in', ['held', 'unread'])
          .execute();

        return rows.length;
      }),
    readWaiting: (threadID: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.work.readWaiting(tx.wired, threadID),
      ),
    openBench: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.open(tx.wired, {
          id,
          cause: [{ type: 'bench.job', id }],
        }),
      ),
    finishBench: (tx: StepTx<BenchScope>, id: string) =>
      current.parts.bench.work.finish(tx.wired, id, { leave: 'ended' }),
    inBench: <T>(work: (tx: WriteTx<BenchScope>) => Promise<T>): Promise<T> =>
      running.host.write(current.parts.bench.feature, work),
    beginBench: (id: string, run: NewRun) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.begin(tx.wired, id, run),
      ),
    stopJob: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        tx.stopCause({ type: 'bench.job', id }),
      ),
    holdJob: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        tx.hold({ type: 'bench.job', id }, 'the user is reading it'),
      ),
    releaseJob: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        tx.release({ type: 'bench.job', id }, 'the user is reading it'),
      ),
    endBench: (id: string) =>
      running.host.write(current.parts.bench.feature, (tx) =>
        current.parts.bench.work.finish(tx.wired, id, { leave: 'ended' }),
      ),
    readBenchResults: (threadID: string) =>
      running.host.read(current.parts.bench.feature, (tx) =>
        current.parts.bench.readResults(tx, threadID),
      ),
    readCrewSessions: () =>
      running.host.read(current.parts.crew.feature, (tx) => current.parts.crew.readSessions(tx)),
    readThreadRow: (threadID: string) =>
      running.host.read(current.parts.service.owner, (tx) => readThreadRow(tx, threadID)),
    readMessageRows: (threadID: string) =>
      running.host.read(current.parts.service.owner, (tx) =>
        tx.db
          .selectFrom('threads_messages')
          .select(['type', 'state', 'sender_key', 'is_forgotten'])
          .where('thread_id', '=', threadID)
          .orderBy('seq')
          .execute(),
      ),
    readWakes: (threadID: string) =>
      running.host.read(current.parts.service.owner, (tx) =>
        tx.db
          .selectFrom('threads_messages')
          .select(['wakes', 'wakes_in_row'])
          .where('thread_id', '=', threadID)
          .orderBy('seq')
          .execute(),
      ),
    releaseThread: (threadID: string) =>
      running.host.write(current.parts.service.owner, (tx) =>
        tx.release({ type: 'threads.thread', id: threadID }, 'the user is reading it'),
      ),
    stop: (graceMs: number) => running.host.host.stop({ graceMs }),
    waitForQuiet,
    runBench: () => running.host.runWorker('threads.bench-1'),
    runDesk: () => running.host.runWorker('threads.desk-1'),
    runCrew: () => running.host.runWorker('threads.crew-1'),
    runDue: () => running.host.runWorker('kernel.due'),
    readTranscript: (threadID: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.readTranscript(tx, threadID),
      ),
    approve: () => answer('approve'),
    reject: () => answer('reject'),
    putOff: async (laterUntilMs: number) => {
      const [question] = await readOpenQuestions();

      if (question === undefined) {
        throw new Error('no question is open');
      }

      return running.host.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'later',
        seenDescriptionVersion: null,
        laterUntilMs,
      });
    },
    readClock: () => running.host.clock,
    readRecord: (query: RecordQuery, threadID = 'home') =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.work.readRecord(tx.wired, threadID, query),
      ),
    forgetMessage: (messageID: string, threadID = 'home') =>
      inDesk((tx) => current.parts.desk.work.forgetMessage(tx.wired, threadID, messageID)),

    // The next start rebuilds every table from the log.
    markTablesStale: () => seedStaleProjections(running.host.store),
    restart: async () => {
      current.parts = buildAll();

      running.host = await running.host.restart(listFeatures(), [current.parts.service]);
    },
  };
}

test('it resolves the actor for each inbox after restart and leaves unbound work unread', async () => {
  const actors = new Map([['press', 'screen']]);

  const ctx = await setupTest('manual', 4, (_wired, id, cause) => {
    const hasJob = cause.some((item) => item.type === 'bench.job' && item.id === id);
    const actor = hasJob ? (actors.get(id) ?? null) : null;

    return Promise.resolve(actor);
  });

  const seen: string[] = [];

  ctx.script.bench = async (step) => {
    seen.push(step.capability.actor.id);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('mill');
  await ctx.tell('mill', 'Grind rye');
  await ctx.openBench('press');
  await ctx.tell('press', 'Press apples');
  await ctx.runBench();

  expect(seen).toStrictEqual(['screen']);

  const before = await ctx.countLate('mill');

  expect(before).toBe(1);

  actors.set('mill', 'assistant');

  await ctx.restart();
  await ctx.runBench();

  expect(seen).toStrictEqual(['screen', 'assistant']);

  const after = await ctx.countLate('mill');

  expect(after).toBe(0);
});

test('it starts no step for an added agent whose work was stopped', async () => {
  const ctx = await setupTest('manual', 4, () => Promise.resolve('scout'));

  const seen: string[] = [];

  ctx.script.bench = (step) => {
    seen.push(step.capability.actor.id);

    return Promise.resolve();
  };

  await ctx.openBench('mill');
  await ctx.tell('mill', 'Grind rye');
  await ctx.stopJob('scout');
  await ctx.runBench();

  const left = await ctx.countLate('mill');

  expect({ seen, left }).toStrictEqual({ seen: [], left: 1 });
});

test("it keeps nothing from a step once the agent's work is stopped under it", async () => {
  const ctx = await setupTest('manual', 4, () => Promise.resolve('scout'));

  const kept: string[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await ctx.stopJob('scout');

    await step.commit(async (tx) => {
      await tx.take(unread);

      kept.push('taken');
    });
  };

  await ctx.openBench('mill');
  await ctx.tell('mill', 'Grind rye');
  await ctx.runBench();

  const left = await ctx.countLate('mill');

  expect({ kept, left }).toStrictEqual({ kept: [], left: 1 });
});

test('it waits out a hold on an added agent, then steps', async () => {
  const ctx = await setupTest('manual', 4, () => Promise.resolve('scout'));

  const seen: string[] = [];

  ctx.script.bench = async (step) => {
    seen.push(step.capability.actor.id);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('mill');
  await ctx.tell('mill', 'Grind rye');
  await ctx.holdJob('scout');
  await ctx.runBench();

  const seenWhileHeld = [...seen];

  await ctx.releaseJob('scout');
  await ctx.runBench();

  expect({ seenWhileHeld, seen }).toStrictEqual({ seenWhileHeld: [], seen: ['scout'] });
});

test('it hears a message, acts once, and answers', async () => {
  const ctx = await setupTest();

  ctx.script.model = buildScript({
    'heard: dig please': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.dig', input: { bed: 'north' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.tell('home', 'dig please');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([
    'heard: dig please',
    '',
    'yard.dig: {"kind":"done","value":"dug north"}',
    'ok',
  ]);
});

test('it hears a message sent during a step before its next model request', async () => {
  const ctx = await setupTest();

  ctx.script.model = buildScript({
    'heard: dig please': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.dig', input: { bed: 'north' } }],
    },
  });

  ctx.outside.dig = async () => {
    await ctx.tell('home', 'and water it');

    return 'dug';
  };

  await ctx.openDesk('home');
  await ctx.tell('home', 'dig please');
  await ctx.runDesk();

  expect(ctx.script.heard.at(1)).toStrictEqual([
    'heard: dig please',
    '',
    'yard.dig: {"kind":"done","value":"dug"}',
    'heard: and water it',
  ]);
});

test('it starts no step for a message that does not wake, and reads it on the next', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'by the way', { wake: false });
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  await ctx.tell('home', 'hello');
  await ctx.runDesk();

  expect({ before, heard: ctx.script.heard }).toStrictEqual({
    before: 0,
    heard: [['heard: by the way', 'heard: hello']],
  });
});

test('it delivers one key once', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  const first = await ctx.tell('home', 'hello');
  const repeat = await ctx.tell('home', 'hello');

  expect(repeat).toStrictEqual({
    kind: 'accepted',
    messageID: first.kind === 'accepted' ? first.messageID : '',
    wakes: true,
    isRepeat: true,
  });
});

test('it hears a message once when its sender delivers the key again', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'hello');
  await ctx.runDesk();
  await ctx.tell('home', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual(['heard: hello', 'ok']);
});

test('it answers unknown for no thread, and ended for one that is over', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.finishDesk('task', 'ended');

  const answers = [await ctx.tell('nowhere', 'hello'), await ctx.tell('task', 'hello')];

  expect(answers).toStrictEqual([{ kind: 'unknown' }, { kind: 'ended' }]);
});

test('it delivers a message even after its source is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.act('yard.fetch', { page: 'peas' });
  await ctx.tell('home', 'about peas', { copies: [{ type: 'yard.page', id: 'peas' }] });
  await ctx.act('yard.forget', { page: 'peas' });
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  await ctx.tell('home', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect({ before, transcript }).toStrictEqual({
    before: 1,
    transcript: ['heard: about peas', 'ok', 'heard: hello', 'ok'],
  });
});

test('it starts no step for a message that wakes later, until its time', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'for tomorrow', { wake: { atMs: 60_000 } });
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  ctx.clock.advance(60_000);

  await ctx.runDesk();

  expect({ before, heard: ctx.script.heard }).toStrictEqual({
    before: 0,
    heard: [['heard: for tomorrow']],
  });
});

test('it starts no step for a message only the user sees, and counts it as nothing waiting', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.inDesk((tx) =>
    ctx.parts().desk.messages.deliver(tx.wired, 'home', 'shown', {
      key: 'photo',
      value: { words: 'a photo of the peas' },

      wake: true,
    }),
  );

  await ctx.runDesk();

  const waiting = await ctx.readWaiting('home');
  const rows = await ctx.readMessageRows('home');

  expect({ heard: ctx.script.heard, waiting }).toStrictEqual({ heard: [], waiting: 0 });
  expect(rows).toMatchObject([{ type: 'desk.shown', state: 'shown', is_forgotten: 0 }]);
});

test('it gives a step the type that declared a message', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.inDesk((tx) =>
    ctx.parts().desk.messages.deliver(tx.wired, 'home', 'note', {
      key: 'peas',
      value: { words: 'water the peas', dueAtMs: 5000 },

      wake: true,
    }),
  );

  await ctx.runDesk();

  const [message] = ctx.script.taken;

  expect({
    type: message?.type,
    isNote: message === undefined ? false : note.is(message),
    shownAs: note.pickShownAs({ words: 'water the peas', dueAtMs: 5000 }),
  }).toStrictEqual({ type: 'desk.note', isNote: true, shownAs: 'note' });
});

test('it shows a message as a message when its type names no element', () => {
  const plain = threads.messages.type({ value: z.object({ words: z.string() }) });

  expect(plain.pickShownAs({ words: 'hello' })).toBe('message');
});

test('it words a message with the formatWords of its type, from the value as a model reads it', () => {
  const due = threads.messages.type({
    value: z.object({ words: z.string(), dueAtMs: z.int() }),
    formatWords: (shown) => `${shown.words}, due ${String(shown.dueAtMs)}`,
  });

  const words = due.formatWords?.({ words: 'water the peas', dueAtMs: 'Tuesday at 9:00' });

  expect(words).toBe('water the peas, due Tuesday at 9:00');
});

test('it hands formatWords the value as a model reads it, with a number and an ID as text too', () => {
  expectTypeOf<
    Shown<{ dueAtMs: number; tags: string[]; bedID: SubjectID<'yard.bed'>; state: 'dug' | 'sown' }>
  >().toEqualTypeOf<{
    readonly dueAtMs: number | string;
    readonly tags: readonly string[];
    readonly bedID: string;
    readonly state: 'dug' | 'sown';
  }>();
});

test('it keeps the pasted spans, device and zone of the words the user sends', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.tell('home', 'see this: peas', {
    value: {
      text: 'see this: peas',
      pasted: [{ start: 10, end: 14, source: 'pasted' }],
      session: 'kitchen phone',
      zone: 'Asia/Tokyo',
    },
  });

  await ctx.runDesk();

  expect(ctx.script.taken.map((message) => message.value)).toStrictEqual([
    {
      text: 'see this: peas',
      pasted: [{ start: 10, end: 14, source: 'pasted' }],
      session: 'kitchen phone',
      zone: 'Asia/Tokyo',
    },
  ]);
});

test('it keeps no span of words whose spans it cannot place', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.tell('home', 'peas', {
    value: { text: 'peas', pasted: [{ start: 2, end: 40, source: 'dropped' }] },
  });

  await ctx.runDesk();

  expect(ctx.script.taken.map((message) => message.value)).toStrictEqual([
    { text: 'peas', pasted: [] },
  ]);
});

test('it starts no step for a thread that is held, and steps the others', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('task');
  await ctx.tell('home', 'hello');
  await ctx.tell('task', 'plant peas');
  await ctx.holdThread('home');
  await ctx.runDesk();

  expect(ctx.script.heard).toStrictEqual([['heard: plant peas']]);
});

test('it keeps a held approval on an ordinary interrupt and a stop by another feature', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  await ctx.openDesk('task');
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();
  await ctx.holdThread('task');

  const approval = await ctx.approve();

  await ctx.interruptDesk('task');

  const stopped = await ctx.inBench((tx) =>
    ctx.parts().bench.work.interrupt(tx.wired, 'task', { rejectHeldApprovals: 'The work ended.' }),
  );

  await ctx.releaseThread('task');
  await ctx.runDue();

  expect({ approval, stopped, planted: ctx.outside.plants }).toMatchObject({
    approval: { kind: 'done', value: { kind: 'held' } },
    stopped: false,
    planted: ['peas'],
  });
});

test('it brings an approved result to the thread after its work finished, once', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  ctx.script.turnEnded = async (tx, end) => {
    if (end.text === 'ok') {
      await ctx.parts().desk.work.finish(tx.wired, end.threadID, { leave: 'open' });
    }
  };

  await ctx.openDesk('task');
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();

  delete ctx.script.turnEnded;

  await ctx.approve();
  await ctx.runDue();
  await ctx.runDue();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript.slice(-2)).toStrictEqual([
    'late call-1: {"kind":"done","value":"planted peas"}',
    'ok',
  ]);
});

test('it tells the thread that a question was put off, and again when it is back', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  await ctx.openDesk('task');
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();
  await ctx.putOff(ctx.readClock().now() + 60_000);
  await ctx.runDue();
  await ctx.runDesk();

  ctx.readClock().advance(60_000);

  await ctx.runDue();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript.slice(-4)).toStrictEqual([
    'late call-1: {"kind":"asked","isBack":false}',
    'ok',
    'late call-1: {"kind":"asked","isBack":true}',
    'ok',
  ]);
});

test('it brings a late result to the thread that started one that has ended', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.openDesk('task', 'home');
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();
  await ctx.finishDesk('task', 'ended');
  await ctx.approve();
  await ctx.runDue();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([
    'late of another thread: {"kind":"done","value":"planted peas"}',
    'ok',
  ]);
});

test('it tells a step of a slow answer once, before its next model request', async () => {
  const ctx = await setupTest();

  const page = Promise.withResolvers<string>();

  ctx.outside.fetch = () => page.promise;

  ctx.script.model = async (transcript) => {
    const last = transcript.at(-1) ?? '';

    if (last === 'heard: fetch peas') {
      return {
        text: '',
        calls: [{ id: 'call-1', operation: 'yard.fetch', input: { page: 'peas' } }],
      };
    }

    if (last.startsWith('yard.fetch')) {
      page.resolve('about peas');

      await waitFor(async () => {
        ctx.clock.advance(10_000);

        await ctx.runDue();

        const late = await ctx.countLate('home');

        expect(late).toBe(1);
      });

      return {
        text: '',
        calls: [{ id: 'call-2', operation: 'yard.dig', input: { bed: 'north' } }],
      };
    }

    return { text: 'ok' };
  };

  await ctx.openDesk('home');
  await ctx.tell('home', 'fetch peas');

  const stepping = ctx.runDesk();

  await waitFor(() => {
    expect(ctx.outside.fetches).toHaveLength(1);
  });

  await waitFor(() => {
    ctx.clock.advance(30_000);

    expect(ctx.script.heard.length).toBeGreaterThanOrEqual(2);
  });

  await stepping;

  await ctx.runDue();
  await ctx.runDesk();

  expect(ctx.script.heard.at(2)).toStrictEqual([
    'heard: fetch peas',
    '',
    'yard.fetch: {"kind":"sending"}',
    '',
    'late call-1: {"kind":"done","value":"about peas"}',
    'yard.dig: {"kind":"done","value":"dug north"}',
  ]);
});

test('it hears one answer once when a cut step learns it by repeating the call', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  const cut = Promise.withResolvers<undefined>();

  // The step dies after the call was asked about, before it kept that answer.
  ctx.script.at = (moment) =>
    moment === 'after-act' ? Promise.reject(new Error('cut')) : Promise.resolve();

  await ctx.openDesk('home');
  await ctx.tell('home', 'plant peas');

  await ctx.runDesk().catch(() => {
    cut.resolve(undefined);
  });

  await cut.promise;

  delete ctx.script.at;

  await ctx.approve();
  await ctx.runDue();
  await ctx.restart();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');
  const waiting = await ctx.countLate('home');

  expect({ transcript, waiting }).toStrictEqual({
    waiting: 0,
    transcript: [
      'heard: plant peas',
      '',
      'yard.plant: {"kind":"done","value":"planted peas"}',
      'ok',
    ],
  });
});

test('it hears one answer once when a crash cuts the step that learned it by repeating the call', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  ctx.crashAt('after-act');

  await ctx.openDesk('home');
  await ctx.tell('home', 'plant peas');

  void ctx.runDesk();

  await ctx.waitForCrash();
  await ctx.approve();
  await ctx.runDue();

  // The step has the answer from repeating the call, and has not kept it.
  ctx.crashAt('after-act');
  void ctx.runDesk();

  await ctx.waitForCrash();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');
  const waiting = await ctx.countLate('home');

  expect({ transcript, waiting, plants: ctx.outside.plants }).toStrictEqual({
    transcript: [
      'heard: plant peas',
      '',
      'yard.plant: {"kind":"done","value":"planted peas"}',
      'ok',
    ],
    waiting: 0,
    plants: ['peas'],
  });
});

test('it lets the step under way commit when nixie stops, and starts no step of another ready thread', async () => {
  const ctx = await setupTest('running');

  const reply = Promise.withResolvers<{ text: string }>();

  ctx.script.model = () => reply.promise;

  await ctx.openDesk('home');
  await ctx.openDesk('shed');
  await ctx.tell('home', 'water the peas');

  await waitFor(() => {
    expect(ctx.script.heard).toHaveLength(1);
  });

  await ctx.tell('shed', 'oil the hinges');

  const stopping = ctx.stop(30_000);

  reply.resolve({ text: 'watered' });

  const report = await stopping;

  expect({
    report,
    home: await ctx.readTranscript('home'),
    shed: await ctx.readTranscript('shed'),
    unread: await ctx.countLate('shed'),
  }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    home: ['heard: water the peas', 'watered'],
    shed: [],
    unread: 1,
  });
});

test('it goes on with a step that a restart cut off after it read its messages', async () => {
  const ctx = await setupTest();

  ctx.script.model = () => Promise.reject(new Error('cut'));

  await ctx.openDesk('home');
  await ctx.tell('home', 'hello');
  await ctx.runDesk().catch(() => {});
  await ctx.restart();

  ctx.script.model = buildScript({});

  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual(['heard: hello', 'ok']);
});

test('it goes on with a step that a crash cut off after it read its messages', async () => {
  const ctx = await setupTest('running');

  ctx.script.model = () => {
    ctx.script.model = buildScript({});

    return ctx.crash();
  };

  await ctx.openDesk('home');
  await ctx.tell('home', 'hello');
  await ctx.waitForCrash();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual(['heard: hello', 'ok']);
});

test('it hears a late result once when a crash cuts its step before the first commit', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.bench = (step) => ctx.parts().bench.runPlantStep(step);

  await ctx.openBench('bench');
  await ctx.tell('bench', 'go');
  await ctx.runBench();

  // The step has ended, and its question waits for the user.
  void ctx.crash();

  await ctx.waitForCrash();
  await ctx.approve();
  await ctx.runDue();

  // The step has its late result from repeating the call, and has kept nothing.
  ctx.crashAt('after-act');
  void ctx.runBench();

  await ctx.waitForCrash();
  await ctx.runBench();

  const results = await ctx.readBenchResults('bench');
  const waiting = await ctx.countLate('bench');

  expect({ results, waiting, plants: ctx.outside.plants }).toStrictEqual({
    results: ['yard.plant: {"kind":"asked"}', 'yard.plant: {"kind":"done","value":"planted peas"}'],
    waiting: 0,
    plants: ['peas'],
  });
});

test.each([
  {
    operation: 'yard.dig',
    input: { bed: 'north' },
    moment: 'before-act',
    digs: ['north'],
    fetches: [],
    value: 'dug north',
  },
  {
    operation: 'yard.dig',
    input: { bed: 'north' },
    moment: 'after-act',
    digs: ['north'],
    fetches: [],
    value: 'dug north',
  },
  {
    operation: 'yard.dig',
    input: { bed: 'north' },
    moment: 'after-commit',
    digs: ['north'],
    fetches: [],
    value: 'dug north',
  },
  {
    operation: 'yard.fetch',
    input: { page: 'peas' },
    moment: 'after-act',
    digs: [],
    fetches: ['peas'],
    value: 'page peas',
  },
  {
    operation: 'yard.fetch',
    input: { page: 'peas' },
    moment: 'after-commit',
    digs: [],
    fetches: ['peas'],
    value: 'page peas',
  },

  // A page is safe to fetch again, so the send goes out twice, and the thread hears one answer.
  {
    operation: 'yard.fetch',
    input: { page: 'peas' },
    moment: 'in-attempt',
    digs: [],
    fetches: ['peas', 'peas'],
    value: 'page peas',
  },
])('it hears one result of $operation when nixie crashes $moment', async (row) => {
  const ctx = await setupTest('running');

  ctx.script.model = buildScript({
    'heard: go': {
      text: '',
      calls: [{ id: 'call-1', operation: row.operation, input: row.input }],
    },
  });

  ctx.crashAt(row.moment);

  await ctx.openDesk('home');
  await ctx.tell('home', 'go');
  await ctx.waitForCrash();

  // A send cut during its attempt goes out again after a wait.
  ctx.clock.advance(30_000);

  await ctx.waitForQuiet();

  const transcript = await ctx.readTranscript('home');
  const waiting = await ctx.countLate('home');

  expect({
    transcript,
    waiting,
    digs: ctx.outside.digs,
    fetches: ctx.outside.fetches,
  }).toStrictEqual({
    transcript: ['heard: go', '', `${row.operation}: {"kind":"done","value":"${row.value}"}`, 'ok'],
    waiting: 0,
    digs: [...row.digs],
    fetches: [...row.fetches],
  });
});

test.each([
  { moment: 'in-attempt', calls: ['spawn build a shed', 'spawn build a shed'] },
  { moment: 'after-act', calls: ['spawn build a shed'] },
  { moment: 'after-commit', calls: ['spawn build a shed'] },
])('it starts one outside session under one key when nixie crashes $moment', async (row) => {
  const ctx = await setupTest('running');

  ctx.crashAt(row.moment);

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');
  await ctx.waitForCrash();

  ctx.clock.advance(30_000);

  await ctx.waitForQuiet();

  const home = await ctx.readTranscript('home');
  const sessions = await ctx.readCrewSessions();
  const waiting = await ctx.countLate('job');
  const thread = await ctx.readThreadRow('job');

  expect({
    calls: ctx.session.calls,
    keys: [...new Set(ctx.session.spawnKeys)],
    home,
    sessions,
    waiting,
    isStepping: thread?.is_stepping,
  }).toStrictEqual({
    calls: [...row.calls],
    keys: [expect.stringMatching(/\S/u)],
    home: [],
    sessions: ['session-1'],
    waiting: 0,
    isStepping: 0,
  });
});

test('it hears one answer once when a cut step keeps everything in one commit', async () => {
  const ctx = await setupTest();

  ctx.askAbout('crew.spawn');

  await ctx.openDesk('home');
  await ctx.openCrew('job');

  await ctx.inDesk((tx) =>
    ctx.parts().desk.messages.deliver(tx.wired, 'job', 'text', {
      key: 'shed',
      value: { text: 'build a shed' },

      wake: true,
    }),
  );

  // The step dies after it acted, before it kept anything.
  ctx.script.at = (moment) =>
    moment === 'after-act' ? Promise.reject(new Error('cut')) : Promise.resolve();

  await ctx.runCrew().catch(() => {});

  delete ctx.script.at;

  await ctx.approve();
  await ctx.waitForSends();
  await ctx.runDue();
  await ctx.restart();
  await ctx.runCrew();

  const waiting = await ctx.countLate('job');

  expect({ calls: ctx.session.calls, waiting }).toStrictEqual({
    calls: ['spawn build a shed'],
    waiting: 0,
  });
});

test('it reads only the words of the user as theirs, and names any other actor', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.postAs('user', 'water the peas', 'phone');
  await ctx.postAs('screen', 'the button was tapped', 'wall');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([
    'the user: water the peas',
    'the actor screen: the button was tapped',
    'ok',
  ]);
});

test('it leads from a message back to the session it was sent from', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.postAs('user', 'water the peas', 'phone');

  const [sentBy] = await ctx.readSendingActions('home');
  const records = await ctx.readActivity();

  expect(records.find((record) => record.id === sentBy)?.cause).toStrictEqual([
    { type: 'desk.session', id: 'phone' },
  ]);
});

test('it leads from a message a step takes back to the action that sent it', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.postAs('user', 'water the peas', 'phone');
  await ctx.runDesk();

  const [sentBy] = await ctx.readSendingActions('home');

  const [message] = ctx.script.taken;

  expect({ from: message?.from, value: message?.value }).toStrictEqual({
    from: { kind: 'user', actorID: 'user', actionID: sentBy ?? '' },
    value: { text: 'water the peas', session: 'phone' },
  });
});

test('#readRecord pages through the record both ways, with what the service told the thread left out', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.dig');

  ctx.script.model = buildScript({
    'heard: dig please': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.dig', input: { bed: 'north' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.tell('home', 'dig please');
  await ctx.runDesk();
  await ctx.approve();
  await ctx.runDue();
  await ctx.tell('home', 'thanks');

  const first = await ctx.readRecord({ limit: 2 });
  const rest = await ctx.readRecord({ after: first[1]?.id ?? '', limit: 10 });
  const before = await ctx.readRecord({ before: rest[0]?.id ?? '', limit: 1 });
  const newest = await ctx.readRecord({ isNewest: true, limit: 1 });

  const toWords = (page: typeof first) =>
    page.map((message) => [message.sender, message.type, message.value]);

  expect([first, rest, before, newest].map((page) => toWords(page))).toStrictEqual([
    [
      ['desk', 'threads.text', { text: 'dig please' }],
      ['desk', 'threads.text', { text: 'ok' }],
    ],
    [['desk', 'threads.text', { text: 'thanks' }]],
    [['desk', 'threads.text', { text: 'ok' }]],
    [['desk', 'threads.text', { text: 'thanks' }]],
  ]);
});

test('#forgetMessage keeps the place of a forgotten message, after a rebuild of the tables too', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'the gate code');
  await ctx.tell('home', 'hello');

  const [secret] = await ctx.readRecord({ limit: 10 });

  const secretID = secret?.id ?? '';

  const forgotten = await ctx.forgetMessage(secretID);
  const again = await ctx.forgetMessage(secretID);
  const before = await ctx.readRecord({ limit: 10 });

  await ctx.markTablesStale();
  await ctx.restart();

  const after = await ctx.readRecord({ limit: 10 });
  const found = await ctx.readRecord({ isForgotten: true, limit: 10 });

  expect({
    results: [forgotten, again],
    before: before.map((message) => [message.id, message.state, message.value]),
    after: after.map((message) => [message.id, message.state, message.value]),
    found: found.map((message) => message.id),
  }).toStrictEqual({
    results: [{ kind: 'forgotten' }, { kind: 'already-forgotten' }],
    before: [
      [secretID, 'forgotten', null],
      [expect.any(String), 'present', { text: 'hello' }],
    ],
    after: before.map((message) => [message.id, message.state, message.value]),
    found: [secretID],
  });
});

test('#forgetMessage answers not-found for a message of another thread', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('shed');
  await ctx.tell('shed', 'the gate code');

  const [message] = await ctx.readRecord({ limit: 1 }, 'shed');
  const forgotten = await ctx.forgetMessage(message?.id ?? '', 'home');

  expect(forgotten).toStrictEqual({ kind: 'not-found' });
});

test('#readRecord reads only what the user wrote, and refuses a thread another feature opened', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'from the desk');
  await ctx.postAs('user', 'from the user', 'phone');
  await ctx.openBench('bench-1');

  const mine = await ctx.readRecord({ isFromUser: true, limit: 10 });

  expect({
    mine: mine.map((message) => message.value),
    other: await Promise.allSettled([ctx.readRecord({ limit: 10 }, 'bench-1')]),
  }).toStrictEqual({
    mine: [{ text: 'from the user', session: 'phone' }],
    other: [{ status: 'rejected', reason: new Error('desk has no thread bench-1') }],
  });
});

test('it refuses to start when no row names a kind of thread that a feature runs', async () => {
  const desk = buildDesk({ model: buildScript({}) });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => false,
    wakeLimit: { times: 20, tells: 'home' },
  });

  const starting = startTestHost({ features: [desk.feature], services: [service] });

  await expect(starting).rejects.toThrow(
    'desk runs threads of the kind desk, which no row of the capabilities table names',
  );
});

test('it refuses to start beside a feature that takes the short ID prefix of a message', async () => {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: { letter: { shortIDPrefix: 'msg', forget: 'plain' } },
    migrations: [],
  });

  const mail = kit.feature({ operations: {} });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 20, tells: 'home' },
  });

  const starting = startTestHost({ features: [mail], services: [service] });

  await expect(starting).rejects.toThrow('share the short ID prefix msg');
});

test('it throws when a feature delivers a type it never declared', async () => {
  const types: MessageTypes = {};

  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: { threads: threads.messages.use(types) },
  });

  const mail = kit.feature({ operations: {} });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 20, tells: 'home' },
  });

  const host = await startTestHost({ features: [mail], services: [service] });

  const delivering = host.write(mail, (tx) =>
    kit.uses.threads.deliver(tx.wired, 'home', 'letter', {
      key: 'one',
      value: { words: 'hello' },

      wake: true,
    }),
  );

  await expect(delivering).rejects.toThrow('mail declares no message type letter');
});

test('it never acts for a step whose thread finished under it', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    await step.commit((tx) => ctx.finishBench(tx, step.thread.id));
    await step.act('call-1', 'yard.dig', { bed: 'north' });
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'dig');
  await ctx.runBench();

  expect(ctx.outside.digs).toStrictEqual([]);
});

test('it never acts for a step kept past its round once its thread has finished', async () => {
  const ctx = await setupTest();

  const kept: { step?: Step<BenchScope> } = {};

  ctx.script.bench = async (step) => {
    kept.step = step;

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'dig');
  await ctx.runBench();
  await ctx.endBench('job');

  const acting = kept.step?.act('call-1', 'yard.dig', { bed: 'north' });

  await expect(acting).rejects.toThrow(StepOverError);

  expect(ctx.outside.digs).toStrictEqual([]);
});

test('it keeps nothing a step commits after its round is over', async () => {
  const ctx = await setupTest();

  const kept: { step?: Step<BenchScope> } = {};

  ctx.script.bench = async (step) => {
    kept.step = step;

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  const committing = kept.step?.commit((tx) => tx.say({ text: 'too late' }));

  await expect(committing).rejects.toThrow(StepOverError);

  const rows = await ctx.readMessageRows('job');

  expect(rows).toStrictEqual([
    {
      type: 'threads.text',
      state: 'taken',
      sender_key: expect.any(String),
      is_forgotten: 0,
    },
  ]);
});

test('it starts no step for a thread whose cause was stopped before the thread was opened', async () => {
  const ctx = await setupTest();

  const stepped: string[] = [];

  ctx.script.bench = async (step) => {
    stepped.push(step.thread.id);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.stopJob('job');
  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  const rows = await ctx.readMessageRows('job');

  expect(stepped).toStrictEqual([]);

  expect(rows).toStrictEqual([
    {
      type: 'threads.text',
      state: 'unread',
      sender_key: expect.any(String),
      is_forgotten: 0,
    },
  ]);
});

test('it keeps nothing a step commits once the cause of its thread was stopped, and waits for the next wake', async () => {
  const ctx = await setupTest();

  const outcomes: string[] = [];

  ctx.script.bench = async (step) => {
    await step.commit((tx) => tx.stopCause({ type: 'bench.job', id: step.thread.id }));

    const outcome = await step
      .commit((tx) => tx.say({ text: 'still here' }))
      .then(() => 'kept')
      .catch((error: unknown) => (error instanceof StepOverError ? 'over' : 'failed'));

    outcomes.push(outcome);
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(outcomes).toStrictEqual(['over']);
});

test('it fails a step that leaves a waking message unread, even when it asks to look again later', async () => {
  const ctx = await setupTest();

  ctx.script.bench = () => Promise.resolve({ nextAtMs: 60_000 });

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it fails a step that took nothing, when one of two messages that woke it was forgotten under it', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const [oldest] = await step.unread();

    await ctx.act('kernel.forget', { subject: { type: 'threads.message', id: oldest?.id } });
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.tell('job', 'and sow the peas');

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it fails a step that leaves the message that woke it beside an idle wake of its own', async () => {
  const ctx = await setupTest();

  let count = 0;

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    count += 1;

    // The first step takes what woke it, and the next takes nothing.
    if (count === 1) {
      await step.commit((tx) => tx.take(unread));
    }

    return { nextAtMs: 3_600_000 * (count + 1) };
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();
  await ctx.tell('job', 'and sow the peas');

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it lets a step that finishes an earlier turn leave the message that came since', async () => {
  const ctx = await setupTest();

  const counts: number[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    counts.push(unread.length);

    const isFirst = counts.length === 1;

    if (isFirst) {
      await ctx.tell('job', 'and sow the peas');
    }

    // The second step only finishes the turn, and takes no message.
    if (counts.length !== 2) {
      await step.commit((tx) => tx.take(unread));
    }

    return isFirst ? { nextAtMs: 0, isTurnOpen: true } : undefined;
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(counts).toStrictEqual([1, 1, 1]);
});

test.each([
  ['the retry of an open turn', { isTurnOpen: true }],
  ['a time of its own, such as an idle wake', {}],
])(
  'it holds %s in a pause, and a message of the user too, until the resume',
  async (_case, end) => {
    const ctx = await setupTest();

    const counts: number[] = [];

    ctx.script.bench = async (step) => {
      const unread = await step.unread();

      counts.push(unread.length);

      await step.commit((tx) => tx.take(unread));

      return counts.length === 1 ? { nextAtMs: ctx.clock.now() + 60_000, ...end } : undefined;
    };

    await ctx.openBench('job');
    await ctx.act('desk.post', { threadID: 'job', words: 'When do I sow peas?' });
    await ctx.runBench();
    await ctx.act('kernel.pause', {});

    ctx.clock.advance(60_000);

    await ctx.act('desk.post', { threadID: 'job', words: 'And beans?' });
    await ctx.runBench();

    const paused = [...counts];

    await ctx.act('kernel.resume', {});
    await ctx.runBench();

    expect({ paused, resumed: counts }).toStrictEqual({ paused: [1], resumed: [1, 1] });
  },
);

test('it holds a step that a crash cut in a pause until the resume', async () => {
  const ctx = await setupTest();

  const counts: number[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    counts.push(unread.length);

    await step.commit((tx) => tx.take(unread));

    if (counts.length === 1) {
      await ctx.crash();
    }
  };

  await ctx.openBench('job');
  await ctx.act('desk.post', { threadID: 'job', words: 'When do I sow peas?' });

  void ctx.runBench();

  await ctx.waitForCrash();
  await ctx.act('kernel.pause', {});
  await ctx.runBench();

  const paused = [...counts];

  await ctx.act('kernel.resume', {});
  await ctx.runBench();

  expect({ paused, resumed: counts }).toStrictEqual({ paused: [1], resumed: [1, 0] });
});

test('it lets a step leave a message beside the late result that it heard from a repeated call', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  const steps: string[] = [];

  ctx.script.bench = async (step) => {
    const result = await step.act('call-1', 'yard.plant', { seed: 'peas' });

    steps.push(result.kind);

    // The second step hears the result, and takes no message.
    if (steps.length !== 2) {
      const unread = await step.unread();

      await step.commit((tx) => tx.take(unread));
    }
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'plant');
  await ctx.runBench();
  await ctx.approve();
  await ctx.runDue();
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(steps).toStrictEqual(['asked', 'done', 'done']);
});

test('it steps a thread again at once for the message that a step left beside the one it took', async () => {
  const ctx = await setupTest();

  const taken: string[][] = [];

  ctx.script.bench = async (step) => {
    const [oldest] = await step.unread();

    const messages = oldest === undefined ? [] : [oldest];

    await step.commit((tx) => tx.take(messages));

    taken.push(messages.map((message) => JSON.stringify(message.value)));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.tell('job', 'and sow the peas');
  await ctx.runBench();

  expect(taken).toStrictEqual([['{"text":"hello"}'], ['{"text":"and sow the peas"}']]);
});

test('it fails a step that took only a message that wakes nobody, and left the one that woke it', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread.filter((message) => message.wakesAtMs === null)));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'by the way', { wake: false });
  await ctx.tell('job', 'hello');

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it fails a step that took only a message that wakes later, and left the one that woke it', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread.filter((message) => message.wakesAtMs === 60_000)));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.tell('job', 'for tomorrow', { wake: { atMs: 60_000 } });

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it fails a step whose take of the message that woke it rolled back', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    const outcome = await step
      .commit(async (tx) => {
        await tx.take(unread);

        throw new Error('the bench tipped over');
      })
      .catch(() => 'rolled back');

    expect(outcome).toBe('rolled back');
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');

  const stepping = ctx.runBench();

  await expect(stepping).rejects.toThrow('the step of job left 1 waking messages unread');
});

test('it steps another ready thread in one slot before stepping again a thread whose step failed', async () => {
  const ctx = await setupTest();

  const stepped: string[] = [];

  // The step of old leaves what woke it unread, so it fails each time.
  ctx.script.bench = async (step) => {
    stepped.push(step.thread.id);

    const unread = await step.unread();

    const taking = step.thread.id === 'old' ? [] : unread;

    await step.commit((tx) => tx.take(taking));
  };

  await ctx.openBench('old');
  await ctx.openBench('new');
  await ctx.tell('old', 'hello');
  await ctx.tell('new', 'hello');
  await Promise.allSettled([ctx.runBench()]);
  await Promise.allSettled([ctx.runBench()]);

  expect(stepped).toStrictEqual(['old', 'new', 'old']);
});

test('it lets a step leave a message unread that wakes later', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    const due = unread.slice(0, 1);

    await step.commit((tx) => tx.take(due));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.tell('job', 'for tomorrow', { wake: { atMs: 60_000 } });

  const stepping = ctx.runBench();

  await expect(stepping).resolves.toBe(60_000);
});

test('it steps a thread again in the same round when its step finished it and left it open', async () => {
  const ctx = await setupTest();

  const calls: number[] = [];

  ctx.script.bench = async (step) => {
    calls.push(calls.length + 1);

    if (calls.length === 1) {
      await step.commit((tx) =>
        ctx.parts().bench.work.finish(tx.wired, step.thread.id, { leave: 'open' }),
      );

      return;
    }

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(calls).toStrictEqual([1, 2]);
});

test('it steps a thread once its hold is released', async () => {
  const ctx = await setupTest('running');

  await ctx.openDesk('home');
  await ctx.holdThread('home');
  await ctx.tell('home', 'hello');
  await ctx.waitForQuiet();
  await ctx.releaseThread('home');
  await ctx.waitForQuiet();

  expect(ctx.script.heard).toStrictEqual([['heard: hello']]);
});

test('it lists no operation whose result nixie keeps no copy of to a step', async () => {
  const ctx = await setupTest();

  const listed: string[][] = [];

  ctx.script.bench = async (step) => {
    const offered = await step.commit((tx) => step.capability.listOffered(tx.wired));

    listed.push(offered.map((listing) => listing.operation));

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(listed).toStrictEqual([['yard.dig', 'yard.fetch', 'yard.plant']]);
});

test('it answers a call whose result nixie keeps no copy of as unreachable, before it acts', async () => {
  const ctx = await setupTest();

  ctx.script.model = buildScript({
    'heard: open the shed': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.unlock', input: { bed: 'north' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.tell('home', 'open the shed');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([
    'heard: open the shed',
    '',
    'yard.unlock: {"kind":"unreachable"}',
    'ok',
  ]);
});

test('it acts for a step beside an operation whose result no JSON schema describes', async () => {
  const ctx = await setupTest();

  ctx.script.model = buildScript({
    'heard: dig the north bed': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.dig', input: { bed: 'north' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.tell('home', 'dig the north bed');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual([
    'heard: dig the north bed',
    '',
    'yard.dig: {"kind":"done","value":"dug north"}',
    'ok',
  ]);
});

test('it keeps no words of a delivery key in the clear once the message is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.act('yard.fetch', { page: 'peas' });

  await ctx.tell('home', 'about peas', {
    key: 'draft words',
    copies: [{ type: 'yard.page', id: 'peas' }],
  });

  await ctx.act('yard.forget', { page: 'peas' });

  const rows = await ctx.readMessageRows('home');

  expect(
    rows.map((row) => ({
      hasWords: row.sender_key.includes('draft words'),
      is_forgotten: row.is_forgotten,
    })),
  ).toStrictEqual([{ hasWords: false, is_forgotten: 0 }]);
});

test('it refuses a step a page of its past that starts at another thread', async () => {
  const ctx = await setupTest();

  const pages: string[] = [];

  await ctx.openDesk('home');
  await ctx.openBench('job');

  const foreign = await ctx.tell('home', 'hello');

  const foreignID = foreign.kind === 'accepted' ? foreign.messageID : '';

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    const page = await step
      .readPast(foreignID, 10)
      .then(() => 'read')
      .catch((error: unknown) => (error instanceof Error ? error.message : 'failed'));

    pages.push(page);
  };

  await ctx.tell('job', 'dig');
  await ctx.runBench();

  expect(pages).toStrictEqual([`the thread job has no message ${foreignID}`]);
});

test('it refuses to start when no row names a kind whose reach is what features bring', async () => {
  const desk = buildDesk({ model: buildScript({}) });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => ['what yard brings'],
    isKindNamed: () => false,
    wakeLimit: { times: 20, tells: 'home' },
  });

  const starting = startTestHost({ features: [desk.feature], services: [service] });

  await expect(starting).rejects.toThrow(
    'desk runs threads of the kind desk, which no row of the capabilities table names',
  );
});

test('it starts when a row names a kind whose only reach is what features bring', async () => {
  const desk = buildDesk({ model: buildScript({}) });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => ['what yard brings'],
    isKindNamed: (kind) => kind === 'desk',
    wakeLimit: { times: 20, tells: 'home' },
  });

  const starting = startTestHost({ features: [desk.feature], services: [service] });

  await expect(starting).resolves.toBeDefined();
});

test.each(['task', 'nowhere'])(
  'it refuses to open a thread that names %s as the thread that started it',
  async (starter) => {
    const ctx = await setupTest();

    await ctx.openDesk('home');

    const opening = ctx.openDesk('task', starter);

    await expect(opening).rejects.toThrow(
      `the thread task names ${starter} as its starter, which is no thread opened before it`,
    );
  },
);

test('it refuses to finish a thread that has ended as anything but ended', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.finishDesk('task', 'ended');

  const finishing = ctx.finishDesk('task', 'open');

  await expect(finishing).rejects.toThrow('the thread task has ended, and stays ended');
});

test('it refuses to start when a feature declares one message type twice', async () => {
  const words = z.object({ words: z.string() });
  const weight = z.object({ weightGrams: z.int() });

  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: {},
    migrations: [],
    uses: {
      letters: threads.messages.use({ letter: threads.messages.type({ value: words }) }),
      parcels: threads.messages.use({ letter: threads.messages.type({ value: weight }) }),
    },
  });

  const mail = kit.feature({ operations: {} });

  const service = threads.create({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 20, tells: 'home' },
  });

  const starting = startTestHost({ features: [mail], services: [service] });

  await expect(starting).rejects.toThrow('mail declares the message type letter twice');
});

test('it ends what the stop caught half way: the session that was starting is ended too', async () => {
  const ctx = await setupTest();

  const spawned = Promise.withResolvers<string>();

  ctx.session.spawn = () => spawned.promise;

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');

  const stepping = ctx.runCrew();

  await waitFor(() => {
    expect(ctx.session.calls).toHaveLength(1);
  });

  await ctx.stopCrew('job');

  spawned.resolve('session-1');

  await stepping;

  await ctx.runDue();
  await ctx.runCrew();

  const job = await ctx.readCrewThread('job');

  expect({ calls: ctx.session.calls, job }).toStrictEqual({
    calls: ['spawn build a shed', 'end session-1'],
    job: { kind: 'crew', state: 'ended', startedBy: 'home' },
  });
});

test('it ends a session that finishes starting after the step that the stop gave', async () => {
  const ctx = await setupTest();

  const spawned = Promise.withResolvers<string>();

  ctx.session.spawn = () => spawned.promise;

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');

  const stepping = ctx.runCrew();

  await waitFor(() => {
    expect(ctx.session.calls).toHaveLength(1);
  });

  await ctx.stopCrew('job');

  await stepping;

  await ctx.runCrew();

  const tidied = await ctx.readCrewThread('job');

  spawned.resolve('session-1');

  await waitFor(async () => {
    ctx.clock.advance(10_000);

    await ctx.runDue();

    const late = await ctx.countLate('job');

    expect(late).toBe(1);
  });

  await ctx.runCrew();

  const job = await ctx.readCrewThread('job');

  expect({ calls: ctx.session.calls, tidied, job }).toStrictEqual({
    calls: ['spawn build a shed', 'end session-1'],
    tidied: { kind: 'crew', state: 'open', startedBy: 'home' },
    job: { kind: 'crew', state: 'ended', startedBy: 'home' },
  });
});

test('it runs one step after a stop, which may act, and only for what had begun', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');
  await ctx.runCrew();
  await ctx.stopCrew('job');
  await ctx.runCrew();

  const job = await ctx.readCrewThread('job');

  expect({ calls: ctx.session.calls, job }).toStrictEqual({
    calls: ['spawn build a shed', 'end session-1'],
    job: { kind: 'crew', state: 'ended', startedBy: 'home' },
  });
});

test('it starts nothing for a message that the stop overtook', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');
  await ctx.stopCrew('job');
  await ctx.runCrew();

  expect(ctx.session.calls).toStrictEqual([]);
});

test('it gives no step after a stop that leaves the thread ended, and the starter hears the late result', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  await ctx.openDesk('home');
  await ctx.openDesk('task', 'home');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();

  const before = await ctx.readTranscript('task');

  await ctx.stopDesk('task', 'ended');
  await ctx.runDue();
  await ctx.runDesk();

  const task = await ctx.readTranscript('task');
  const home = await ctx.readTranscript('home');

  expect({ task, home }).toStrictEqual({
    task: before,
    home: ['late of another thread: {"kind":"withdrawn"}', 'ok'],
  });
});

test('it ends a running action and a running step at once when the run stops', async () => {
  const ctx = await setupTest();

  ctx.outside.dig = (_bed, signal) => waitForAbort(signal);

  ctx.script.model = buildScript({
    'heard: dig please': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.dig', input: { bed: 'north' } }],
    },
  });

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'dig please');

  const stepping = ctx.runDesk();

  await waitFor(() => {
    expect(ctx.outside.digs).toStrictEqual(['north']);
  });

  await ctx.stopDesk('task', 'ended');

  await stepping;

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: dig please', '']);
});

test('it keeps nothing from a step whose run finished under it', async () => {
  const ctx = await setupTest();

  ctx.script.model = async () => {
    await ctx.finishDesk('task', 'open');

    return { text: 'too late' };
  };

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello']);
});

test('it throws StepOverError from a commit once a new run begins under the step', async () => {
  const ctx = await setupTest();

  const outcomes: string[] = [];

  // The first step begins a run under itself, and the next steps under that run.
  ctx.script.bench = async (step) => {
    if (step.thread.run === null) {
      await ctx.beginBench(step.thread.id, { run: { type: 'bench.job', id: 'run-1' } });
    }

    const unread = await step.unread();

    const outcome = await step
      .commit((tx) => tx.take(unread))
      .then(() => 'kept')
      .catch((error: unknown) => (error instanceof StepOverError ? 'over' : 'failed'));

    outcomes.push(outcome);
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(outcomes).toStrictEqual(['over', 'kept']);
});

test('it refuses an action from a step once a new run begins under it, and runs nothing', async () => {
  const ctx = await setupTest();

  const outcomes: string[] = [];

  // The first step begins a run under itself, and the next steps under that run.
  ctx.script.bench = async (step) => {
    const isOld = step.thread.run === null;

    if (isOld) {
      await ctx.beginBench(step.thread.id, { run: { type: 'bench.job', id: 'run-1' } });
    }

    const unread = await step.unread();

    const outcome = await step
      .act('call-1', 'yard.dig', { bed: isOld ? 'old' : 'new' })
      .then((result) => result.kind)
      .catch((error: unknown) => (error instanceof StepOverError ? 'over' : 'failed'));

    outcomes.push(outcome);

    if (!isOld) {
      await step.commit((tx) => tx.take(unread));
    }
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'dig');
  await ctx.runBench();

  expect({ outcomes, digs: ctx.outside.digs }).toStrictEqual({
    outcomes: ['over', 'done'],
    digs: ['new'],
  });
});

test('it brings an approved result to the thread after its run finished, once', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  ctx.script.model = buildScript({
    'heard: plant peas': {
      text: '',
      calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'peas' } }],
    },
  });

  ctx.script.turnEnded = async (tx, end) => {
    if (end.text === 'ok') {
      await ctx.parts().desk.work.finish(tx.wired, end.threadID, { leave: 'open' });
    }
  };

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'plant peas');
  await ctx.runDesk();

  delete ctx.script.turnEnded;

  await ctx.approve();
  await ctx.runDue();
  await ctx.runDue();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript.slice(-2)).toStrictEqual([
    'late call-1: {"kind":"done","value":"planted peas"}',
    'ok',
  ]);
});

test('it ends the turn on an interrupt, keeps the run, and goes on with the next message', async () => {
  const ctx = await setupTest();

  ctx.script.model = (_transcript, signal) => waitForAbort(signal);

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'hello');

  const stepping = ctx.runDesk();

  await waitFor(() => {
    expect(ctx.script.heard).toHaveLength(1);
  });

  await ctx.interruptDesk('task');

  await stepping;

  ctx.script.model = buildScript({});

  await ctx.tell('task', 'go on');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello', 'interrupted', 'heard: go on', 'ok']);
});

test('it ends the turn after a restart, when nixie died before the step heard the interrupt', async () => {
  const ctx = await setupTest();

  // A step that never answers stands for the one that died.
  ctx.script.model = () => new Promise(() => {});

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.tell('task', 'hello');

  void ctx.runDesk();

  await waitFor(() => {
    expect(ctx.script.heard).toHaveLength(1);
  });

  await ctx.interruptDesk('task');

  ctx.script.model = buildScript({});

  await ctx.restart();
  await ctx.runDesk();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello', 'interrupted']);
});

test('it steps at once to end the turn of a thread that waits to look again, on an interrupt', async () => {
  const ctx = await setupTest();

  const heard: boolean[] = [];

  ctx.script.bench = async (step) => {
    heard.push(step.interrupted.aborted);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    return { nextAtMs: ctx.clock.now() + 3_600_000 };
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'check back in an hour');
  await ctx.runBench();
  await ctx.inBench((tx) => ctx.parts().bench.work.interrupt(tx.wired, 'job'));
  await ctx.runBench();

  expect(heard).toStrictEqual([false, true]);
});

test('it keeps no interrupt for a thread with no turn to end', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.beginDesk('task', { runID: 'run-1' });
  await ctx.interruptDesk('task');
  await ctx.tell('task', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello', 'ok']);
});

test('it begins a run for a message that reaches an open thread between runs', async () => {
  const ctx = await setupTest();

  const runs: (SubjectRef | null)[] = [];

  ctx.script.benchWoken = (tx, threadID) =>
    ctx.parts().bench.work.begin(tx.wired, threadID, { run: { type: 'bench.job', id: 'run-2' } });

  ctx.script.bench = async (step) => {
    runs.push(step.thread.run);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.beginBench('job', { run: { type: 'bench.job', id: 'run-1' } });
  await ctx.inBench((tx) => ctx.parts().bench.work.finish(tx.wired, 'job', { leave: 'open' }));
  await ctx.tell('job', 'one more thing');
  await ctx.runBench();

  expect(runs).toStrictEqual([{ type: 'bench.job', id: 'run-2' }]);
});

test.each([
  [
    'an ended thread',
    (ctx: Awaited<ReturnType<typeof setupTest>>) => ctx.finishDesk('task', 'ended'),
    {},
    'the thread task has ended, so no run begins on it',
  ],
  [
    'a second run',
    (ctx: Awaited<ReturnType<typeof setupTest>>) => ctx.beginDesk('task', { runID: 'run-1' }),
    {},
    'the thread task has a run; finish or stop it before the next',
  ],
  [
    'a run that is not its own subject',
    () => Promise.resolve(),
    { run: { type: 'yard.seed', id: 'peas' } },
    'desk began a run of yard.seed; a run is a subject of its own',
  ],
  [
    'operations wider than the kind column',
    () => Promise.resolve(),
    { operations: ['yard.dig', 'crew.spawn'] },
    'the thread task may not do crew.spawn',
  ],
])('#begin refuses %s', async (_case, seed, run, refusal) => {
  const ctx = await setupTest();

  await ctx.openDesk('task');

  await seed(ctx);

  const beginning = ctx.inDesk((tx) =>
    ctx.parts().desk.work.begin(tx.wired, 'task', {
      run: { type: 'desk.run', id: 'run-2' },
      ...run,
    }),
  );

  await expect(beginning).rejects.toThrow(refusal);
});

test('it refuses a job wider than its starter', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.beginDesk('home', { runID: 'run-1', operations: ['yard.dig', 'yard.plant'] });
  await ctx.openDesk('task', 'home');

  const beginning = ctx.beginDesk('task', {
    runID: 'run-2',
    operations: ['yard.dig', 'yard.fetch'],
  });

  await expect(beginning).rejects.toThrow('the thread task may not do yard.fetch');
});

test('it keeps what a job was not given from every job it starts', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.beginDesk('home', {
    runID: 'run-1',
    operations: ['yard.dig', 'yard.plant'],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
  });

  await ctx.openDesk('task', 'home');
  await ctx.beginDesk('task', { runID: 'run-2' });
  await ctx.openDesk('sub', 'task');

  const allowed = await ctx.readAllowed('sub');

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.plant'],
    triggers: [],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
    withheld: ['yard.fetch', 'yard.unlock', 'yard.measure'],
  });
});

test('it keeps what a job was not given from what starts after the job ended', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.beginDesk('home', {
    runID: 'run-1',
    operations: ['yard.dig', 'yard.plant'],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
  });

  await ctx.finishDesk('home', 'ended');
  await ctx.openDesk('task', 'home');

  const allowed = await ctx.readAllowed('task');

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.plant'],
    triggers: [],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
    withheld: ['yard.fetch', 'yard.unlock', 'yard.measure'],
  });
});

test('it lets go of what a job was narrowed to when the job leaves its thread open', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.beginDesk('home', {
    runID: 'run-1',
    operations: ['yard.dig'],
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
  });

  await ctx.finishDesk('home', 'open');

  const allowed = await ctx.readAllowed('home');

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.fetch', 'yard.plant', 'yard.unlock', 'yard.measure'],
    triggers: [],
    onlyUses: [],
    withheld: [],
  });
});

test('it reads what a thread may do as null for a thread nixie does not know', async () => {
  const ctx = await setupTest();
  const allowed = await ctx.readAllowed('nowhere');

  expect(allowed).toBeNull();
});

test('it reads what a thread may do as its column narrowed by its run and its starter', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.beginDesk('home', {
    runID: 'run-1',
    operations: ['yard.dig', 'yard.fetch', 'yard.plant'],
  });

  await ctx.openDesk('task', 'home');

  await ctx.beginDesk('task', {
    runID: 'run-2',
    operations: ['yard.dig', 'yard.fetch'],
    onlyUses: [{ type: 'yard.seed', in: ['beans'] }],
  });

  const allowed = await ctx.readAllowed('task');

  expect(allowed).toStrictEqual({
    operations: ['yard.dig', 'yard.fetch'],
    triggers: [],
    onlyUses: [{ type: 'yard.seed', in: ['beans'] }],
    withheld: ['yard.unlock', 'yard.measure', 'yard.plant'],
  });
});

test('it gives a step the onlyUses of its run and of its starter', async () => {
  const ctx = await setupTest();

  const limits: unknown[] = [];

  ctx.script.bench = async (step) => {
    limits.push(step.capability.onlyUses);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('starter');

  await ctx.beginBench('starter', {
    run: { type: 'bench.job', id: 'run-1' },
    onlyUses: [{ type: 'yard.seed', in: ['peas', 'beans'] }],
  });

  await ctx.inBench((tx) =>
    ctx.parts().bench.work.open(tx.wired, { id: 'job', cause: [], startedBy: 'starter' }),
  );

  await ctx.beginBench('job', {
    run: { type: 'bench.job', id: 'run-2' },
    onlyUses: [{ type: 'yard.seed', in: ['peas'] }],
  });

  await ctx.tell('job', 'plant');
  await ctx.runBench();

  expect(limits).toStrictEqual([
    [
      { type: 'yard.seed', in: ['peas', 'beans'] },
      { type: 'yard.seed', in: ['peas'] },
    ],
  ]);
});

type RunSeed = (ctx: Awaited<ReturnType<typeof setupTest>>) => Promise<unknown>;

test.each([
  {
    name: 'rejects a repeat of a call the user rejected in its run',
    begin: ((ctx) =>
      ctx.beginBench('job', { run: { type: 'bench.job', id: 'run-1' } })) satisfies RunSeed,
    kinds: ['asked', 'rejected'],
  },
  {
    name: 'asks again for a call the user rejected in a thread with no run',
    begin: (() => Promise.resolve()) satisfies RunSeed,
    kinds: ['asked', 'asked'],
  },
])('it $name', async (row) => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  const kinds: string[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();
    const result = await step.act(`plant-${kinds.length}`, 'yard.plant', { seed: 'peas' });

    kinds.push(result.kind);

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await row.begin(ctx);
  await ctx.tell('job', 'plant');
  await ctx.runBench();
  await ctx.reject();
  await ctx.tell('job', 'plant again');
  await ctx.runBench();

  expect(kinds).toStrictEqual([...row.kinds]);
});

test('it stops two threads that keep waking each other, and tells the home thread once', async () => {
  const ctx = await setupTest();

  // Each thread answers whatever it hears by writing to the other.
  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID === 'home') {
      return;
    }

    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });
  };

  await ctx.openDesk('home');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();

  const home = await ctx.readTranscript('home');
  const first = await ctx.readTranscript('a');
  const second = await ctx.readTranscript('b');

  expect({
    home,
    turns: [...first, ...second].filter((line) => line === 'ok').length,
  }).toStrictEqual({ home: ['the wake limit', 'ok'], turns: 5 });
});

test.each([
  [
    'the user writes',
    (ctx: Awaited<ReturnType<typeof setupTest>>) => ctx.postAs('user', 'again', 'phone', 'a'),
  ],
  ['a feature writes', (ctx: Awaited<ReturnType<typeof setupTest>>) => ctx.tell('a', 'again')],
  [
    'a timer comes due',
    async (ctx: Awaited<ReturnType<typeof setupTest>>) => {
      await ctx.tell('a', 'again', { wake: { atMs: ctx.clock.now() + 60_000 } });

      ctx.clock.advance(60_000);
    },
  ],
])('it starts a new count when %s', async (_case, send) => {
  const ctx = await setupTest();

  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID !== 'home') {
      const other = end.threadID === 'a' ? 'b' : 'a';

      await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
        key: tx.newID(),
        value: { text: 'and you?' },

        wake: true,
        from: { thread: end.threadID },
      });
    }
  };

  await ctx.openDesk('home');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  await send(ctx);

  await ctx.runDesk();

  expect(ctx.script.heard.length - before).toBe(6);
});

test.each([
  { name: 'lower', to: 2, turns: 3 },
  { name: 'higher', to: 6, turns: 7 },
])('it holds a $name wake limit from the next message between two threads', async (row) => {
  const limit = { times: 4 };

  const ctx = await setupTest('manual', () => Promise.resolve(limit.times));

  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID === 'home') {
      return;
    }

    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });

    // The first message went out under a limit of 4.
    limit.times = row.to;
  };

  await ctx.openDesk('home');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();

  const home = await ctx.readTranscript('home');
  const first = await ctx.readTranscript('a');
  const second = await ctx.readTranscript('b');

  expect({
    home,
    turns: [...first, ...second].filter((line) => line === 'ok').length,
  }).toStrictEqual({ home: ['the wake limit', 'ok'], turns: row.turns });
});

test('it asks for a wake limit that can change only for a message from a thread', async () => {
  const asked = { count: 0 };

  const ctx = await setupTest('manual', () => {
    asked.count += 1;

    return Promise.resolve(4);
  });

  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'from a feature');
  await ctx.postAs('user', 'from the user', 'phone', 'a');
  await ctx.runDesk();

  const others = asked.count;

  await ctx.tell('a', 'from a thread', { from: { thread: 'b' } });

  expect({ others, thread: asked.count }).toStrictEqual({ others: 0, thread: 1 });
});

test.each([0, -1, 1.5])('it refuses a wake limit of %p', (times) => {
  const creating = () =>
    threads.create({
      actorID: 'assistant',
      userID: 'user',
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times, tells: 'home' },
    });

  expect(creating).toThrow(`wakeLimit.times is ${String(times)}`);
});

test('it counts a reply that a step sends before it takes what woke it from that message', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 2 }]);
});

test('it counts no timer that is not yet due among what woke a step', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.tell('job', 'tomorrow', { wake: { atMs: ctx.clock.now() + 60_000 } });
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 2 }]);
});

test('it tells the home thread once when home writes on after the wake limit', async () => {
  const ctx = await setupTest();

  const replies = { count: 0 };

  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID === 'home' && replies.count >= 3) {
      return;
    }

    if (end.threadID === 'home') {
      replies.count += 1;
    }

    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });
  };

  await ctx.openDesk('home');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();

  const home = await ctx.readTranscript('home');

  expect(home).toStrictEqual(['the wake limit', 'ok']);
});

test('it leaves a waking message that an interrupted step did not take to the next step', async () => {
  const ctx = await setupTest();

  const heard: { isInterrupted: boolean; count: number }[] = [];

  ctx.script.bench = async (step) => {
    const isInterrupted = step.interrupted.aborted;

    const unread = await step.unread();

    heard.push({ isInterrupted, count: unread.length });

    if (!isInterrupted) {
      await step.commit((tx) => tx.take(unread));
    }

    return { nextAtMs: ctx.clock.now() + 3_600_000 };
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'check back in an hour');
  await ctx.runBench();
  await ctx.inBench((tx) => ctx.parts().bench.work.interrupt(tx.wired, 'job'));
  await ctx.tell('job', 'check back in two');
  await ctx.runBench();

  expect(heard).toStrictEqual([
    { isInterrupted: false, count: 1 },
    { isInterrupted: true, count: 1 },
    { isInterrupted: false, count: 1 },
  ]);
});

test('#interrupt answers false for a thread that another feature opened, and changes nothing', async () => {
  const ctx = await setupTest();

  const heard: boolean[] = [];

  ctx.script.bench = async (step) => {
    heard.push(step.interrupted.aborted);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    return { nextAtMs: ctx.clock.now() + 3_600_000 };
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'check back in an hour');
  await ctx.runBench();

  const isOwn = await ctx.interruptDesk('job');

  await ctx.runBench();

  expect({ isOwn, heard }).toStrictEqual({ isOwn: false, heard: [false] });
});

test('it looks again when an interrupted step asks to', async () => {
  const ctx = await setupTest();

  const heard: boolean[] = [];

  ctx.script.bench = async (step) => {
    heard.push(step.interrupted.aborted);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    return { nextAtMs: ctx.clock.now() + 100 };
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'check back soon');
  await ctx.runBench();
  await ctx.inBench((tx) => ctx.parts().bench.work.interrupt(tx.wired, 'job'));
  await ctx.runBench();

  ctx.clock.advance(100);

  await ctx.runBench();

  expect(heard).toStrictEqual([false, true, false]);
});

test.each([
  ['alone', [], { run: null, types: ['threads.runStopped'] }],
  [
    'beside another message',
    ['go on'],
    { run: { type: 'bench.job', id: 'run-2' }, types: ['threads.runStopped', 'threads.text'] },
  ],
])(
  'it begins a run for the step after a stop only for a message that came %s',
  async (_case, words, expected) => {
    const ctx = await setupTest();

    const steps: { run: SubjectRef | null; types: string[] }[] = [];

    ctx.script.benchWoken = (tx, threadID) =>
      ctx.parts().bench.work.begin(tx.wired, threadID, { run: { type: 'bench.job', id: 'run-2' } });

    ctx.script.bench = async (step) => {
      const unread = await step.unread();

      steps.push({ run: step.thread.run, types: unread.map((message) => message.type) });

      await step.commit((tx) => tx.take(unread));
    };

    await ctx.openBench('job');
    await ctx.beginBench('job', { run: { type: 'bench.job', id: 'run-1' } });
    await ctx.inBench((tx) => ctx.parts().bench.work.stop(tx.wired, 'job', { leave: 'open' }));

    for (const text of words) {
      await ctx.tell('job', text);
    }

    await ctx.runBench();

    expect(steps).toStrictEqual([expected]);
  },
);

test('it tells the home thread once when its own message is the one past the wake limit', async () => {
  const ctx = await setupTest();

  ctx.script.turnEnded = async (tx, end) => {
    const other = end.threadID === 'home' ? 'a' : 'home';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });
  };

  await ctx.openDesk('home');
  await ctx.openDesk('a');
  await ctx.tell('home', 'say hello to a');
  await ctx.runDesk();

  const home = await ctx.readTranscript('home');

  expect(home.filter((line) => line === 'the wake limit')).toStrictEqual(['the wake limit']);
});

test('it counts a reply from what woke the step, after the step took only a message that wakes nothing', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    const quiet = unread.slice(0, 1);
    const rest = unread.slice(1);

    await step.commit((tx) => tx.take(quiet));

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );

    await step.commit((tx) => tx.take(rest));
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'for later', { wake: false });
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 2 }]);
});

test('it begins no run when it runs again a step after a stop that was cut once it took runStopped', async () => {
  const ctx = await setupTest();

  const runs: (SubjectRef | null)[] = [];

  ctx.script.benchWoken = (tx, threadID) =>
    ctx.parts().bench.work.begin(tx.wired, threadID, { run: { type: 'bench.job', id: 'run-2' } });

  ctx.script.bench = async (step) => {
    runs.push(step.thread.run);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    if (runs.length === 1) {
      throw new Error('cut');
    }
  };

  await ctx.openBench('job');
  await ctx.beginBench('job', { run: { type: 'bench.job', id: 'run-1' } });
  await ctx.inBench((tx) => ctx.parts().bench.work.stop(tx.wired, 'job', { leave: 'open' }));
  await Promise.allSettled([ctx.runBench()]);
  await ctx.runBench();

  expect(runs).toStrictEqual([null, null]);
});

test('it starts no step of a thread whose feature holds the run it begins as the thread wakes', async () => {
  const ctx = await setupTest();

  const runs: (SubjectRef | null)[] = [];

  ctx.script.benchWoken = async (tx, threadID) => {
    await ctx.parts().bench.work.begin(tx.wired, threadID, {
      run: { type: 'bench.job', id: 'seedlings-run' },
    });

    await tx.hold({ type: 'bench.job', id: 'seedlings-run' }, 'limit');
  };

  ctx.script.bench = async (step) => {
    runs.push(step.thread.run);

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'sow the seedlings');
  await ctx.runBench();

  expect(runs).toStrictEqual([]);
});

test('it counts a reply from the lowest count due as the step began, though the step took only a higher one first', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread.slice(0, 1)));

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );

    await step.commit((tx) => tx.take(unread.slice(1)));
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 1 }]);
});

test('it keeps the count of a step when it takes a timer that came due after the step began', async () => {
  const ctx = await setupTest();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread.slice(0, 1)));

    ctx.clock.advance(60_000);

    await step.commit((tx) => tx.take(unread.slice(1)));

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.tell('job', 'in a minute', { wake: { atMs: ctx.clock.now() + 60_000 } });
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 2 }]);
});

test.each([
  ['together', [[0, 1]]],
  ['the notice first', [[0], [1]]],
  ['the later message first', [[1], [0]]],
])(
  'it tells the home thread once when home takes a notice and a message at the same count %s',
  async (_case, takes) => {
    const ctx = await setupTest();

    ctx.script.turnEnded = async (tx, end) => {
      const other = end.threadID === 'a' ? 'b' : 'a';

      await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
        key: tx.newID(),
        value: { text: 'and you?' },

        wake: true,
        from: { thread: end.threadID },
      });
    };

    ctx.script.bench = async (step) => {
      const unread = await step.unread();

      for (const [index, take] of takes.entries()) {
        await step.commit((tx) => tx.take(take.flatMap((at) => unread.slice(at, at + 1))));

        await ctx.inDesk((tx) =>
          ctx.parts().desk.messages.deliver(tx.wired, 'a', 'text', {
            key: `answer ${String(index)}`,
            value: { text: 'enough' },

            wake: true,
            from: { thread: step.thread.id },
          }),
        );
      }
    };

    await ctx.openBench('home');
    await ctx.openDesk('a');
    await ctx.openDesk('b');
    await ctx.tell('a', 'say hello to b');
    await ctx.runDesk();
    await ctx.tell('home', 'and me?', { from: { thread: 'b' } });
    await ctx.runBench();

    const rows = await ctx.readMessageRows('home');

    expect(rows.map((row) => row.type)).toStrictEqual(['threads.wakeLimitReached', 'threads.text']);
  },
);

test('it tells the home thread once when home takes a message and a later notice at the same count', async () => {
  const ctx = await setupTest();

  // b's second turn answers the count of 3, so its message to home carries 4.
  const turnsOfB = { count: 0 };

  ctx.script.turnEnded = async (tx, end) => {
    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });

    if (end.threadID === 'b') {
      turnsOfB.count += 1;
    }

    if (turnsOfB.count === 2 && end.threadID === 'b') {
      await ctx.parts().desk.messages.deliver(tx.wired, 'home', 'text', {
        key: 'and me?',
        value: { text: 'and me?' },

        wake: true,
        from: { thread: 'b' },
      });
    }
  };

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'a', 'text', {
        key: 'enough',
        value: { text: 'enough' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );
  };

  await ctx.openBench('home');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();
  await ctx.runBench();

  const rows = await ctx.readMessageRows('home');

  expect(rows.map((row) => row.type)).toStrictEqual(['threads.text', 'threads.wakeLimitReached']);
});

test('it tells the home thread once when a step past the wake limit writes to one thread between two takes', async () => {
  const ctx = await setupTest();

  ctx.script.turnEnded = async (tx, end) => {
    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.messages.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?' },

      wake: true,
      from: { thread: end.threadID },
    });
  };

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    for (const [index, message] of unread.entries()) {
      await step.commit((tx) => tx.take([message]));

      await ctx.inDesk((tx) =>
        ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
          key: `answer ${String(index)}`,
          value: { text: 'answer' },

          wake: true,
          from: { thread: step.thread.id },
        }),
      );
    }
  };

  await ctx.openBench('home');
  await ctx.openBench('job');
  await ctx.openDesk('a');
  await ctx.openDesk('b');
  await ctx.openDesk('reply');
  await ctx.holdThread('home');
  await ctx.tell('a', 'say hello to b');
  await ctx.runDesk();
  await ctx.tell('job', 'first', { from: { thread: 'b' } });
  await ctx.tell('job', 'second', { from: { thread: 'b' } });

  const before = await ctx.readMessageRows('home');

  await ctx.runBench();

  const rows = await ctx.readMessageRows('home');

  expect(rows.slice(before.length).map((row) => row.type)).toStrictEqual([
    'threads.wakeLimitReached',
  ]);
});

test('it counts a reply from the message a cut step took, when the step runs again for a later one', async () => {
  const ctx = await setupTest();

  const steps = { count: 0 };

  ctx.script.bench = async (step) => {
    steps.count += 1;

    const unread = await step.unread();

    await step.commit((tx) => tx.take(unread));

    if (steps.count === 1) {
      throw new Error('cut');
    }

    await ctx.inDesk((tx) =>
      ctx.parts().desk.messages.deliver(tx.wired, 'reply', 'text', {
        key: 'answer',
        value: { text: 'answer' },

        wake: true,
        from: { thread: step.thread.id },
      }),
    );
  };

  await ctx.openDesk('asker');
  await ctx.openDesk('reply');
  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await Promise.allSettled([ctx.runBench()]);
  await ctx.tell('job', 'question', { from: { thread: 'asker' } });
  await ctx.runBench();

  const wakes = await ctx.readWakes('reply');

  expect(wakes).toStrictEqual([{ wakes: 1, wakes_in_row: 1 }]);
});

test('it rolls back two saves of one reply and can retry with the same reserved ID', async () => {
  const ctx = await setupTest();

  const rows: Message[] = [];
  const ids: string[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    const reply = await step.commit(async (tx) => {
      await tx.take(unread);

      return tx.reserveReply();
    });

    ids.push(reply.messageID);

    const duplicate = step.commit(async (tx) => {
      await tx.say({ text: 'Rolled back.' }, reply);
      await tx.say({ text: 'Duplicate.' }, reply);
    });

    await expect(duplicate).rejects.toThrow('the reply was already saved');

    const saved = await step.commit((tx) => tx.say({ text: 'Retried.' }, reply));

    ids.push(saved);

    await expect(step.commit((tx) => tx.say({ text: 'Again.' }, reply))).rejects.toThrow(
      'the reply was already saved',
    );

    const past = await step.readPast(null, 10);

    rows.push(...past);
  };

  await ctx.openBench('job');
  await ctx.tell('job', 'hello');
  await ctx.runBench();

  expect(ids).toStrictEqual([expect.any(String), ids[0] ?? '']);
  expect(rows[1]?.id).toBe(ids[0]);
  expect(rows.map((row) => row.value)).toStrictEqual([{ text: 'hello' }, { text: 'Retried.' }]);
});

test('it refuses a reply reserved on another thread', async () => {
  const ctx = await setupTest();

  const reserved = Promise.withResolvers<ReservedReply>();

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    await step.commit(async (tx) => {
      await tx.take(unread);

      const reply = await tx.reserveReply();

      reserved.resolve(reply);
    });
  };

  await ctx.openBench('first');
  await ctx.tell('first', 'hello');
  await ctx.runBench();

  const reply = await reserved.promise;

  ctx.script.bench = async (step) => {
    await step.commit((tx) => tx.say({ text: 'Wrong thread.' }, reply));
  };

  await ctx.openBench('second');
  await ctx.tell('second', 'hello');

  await expect(ctx.runBench()).rejects.toThrow('the reply belongs to a different thread');
});

test('it keeps no slot for a thread that waits on a card, so another thread steps meanwhile', async () => {
  const ctx = await setupTest();

  ctx.askAbout('yard.plant');

  const steps: string[] = [];

  ctx.script.bench = async (step) => {
    const unread = await step.unread();

    if (step.thread.id === 'check') {
      const result = await step.act('call-1', 'yard.plant', { seed: 'peas' });

      steps.push(`check ${result.kind}`);
    } else {
      steps.push(step.thread.id);
    }

    await step.commit((tx) => tx.take(unread));
  };

  await ctx.openBench('check');
  await ctx.openBench('chat');
  await ctx.tell('check', 'plant');
  await ctx.runBench();
  await ctx.tell('chat', 'hello');
  await ctx.runBench();

  expect({ steps, plants: ctx.outside.plants }).toStrictEqual({
    steps: ['check asked', 'chat'],
    plants: [],
  });
});
