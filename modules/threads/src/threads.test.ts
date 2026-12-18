import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import type { Actor, Ruling, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { text } from './messages/own-types.ts';
import { buildScript } from './test-utils/build-script.ts';
import { buildCrew, buildDesk, buildYard } from './test-utils/index.ts';
import type { DeskModel, DeskOptions, DeskScope, YardOutside } from './test-utils/index.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';
import { threads } from './threads.ts';
import type { RecordQuery, ThreadsTables } from './types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const screen: Actor = { id: 'screen', label: 'Wall screen' };

  const outside: YardOutside & { digs: string[]; fetches: string[] } = {
    digs: [],
    fetches: [],
    dig: (bed) => Promise.resolve(`dug ${bed}`),
    fetch: (page) => Promise.resolve(`page ${page}`),
  };

  const session: { calls: string[]; spawn: () => Promise<string> } = {
    calls: [],
    spawn: () => Promise.resolve('session-1'),
  };

  const script: {
    model: DeskModel;
    heard: (readonly string[])[];
    turnEnded?: DeskOptions['turnEnded'];
    woken?: DeskOptions['woken'];
    at?: DeskOptions['at'];
  } = { model: buildScript({}), heard: [] };

  const allow: Ruling = { kind: 'allow', reason: { text: 'fine', credits: [] } };

  const rulings = new Map<string, Ruling>();

  // The crew's step dies after it acted, before it kept anything.
  const cutCrew = { isOn: false };

  const buildAll = () => {
    const desk = buildDesk({
      model: (transcript, signal) => {
        script.heard.push(transcript);

        return script.model(transcript, signal);
      },
      turnEnded: (tx, end) => script.turnEnded?.(tx, end) ?? Promise.resolve(),
      at: (moment) => script.at?.(moment) ?? Promise.resolve(),
      ...(script.woken === undefined ? {} : { woken: script.woken }),
    });

    const crew = buildCrew(
      {
        spawn: (brief) => {
          session.calls.push(`spawn ${brief}`);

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
      () => (cutCrew.isOn ? Promise.reject(new Error('cut')) : Promise.resolve()),
    );

    const yard = buildYard({
      dig: (bed, signal) => {
        outside.digs.push(bed);

        return outside.dig(bed, signal);
      },
      fetch: (page, signal) => {
        outside.fetches.push(page);

        return outside.fetch(page, signal);
      },
    });

    const service = threads({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) =>
        kind === 'desk'
          ? ['yard.dig', 'yard.fetch', 'yard.plant']
          : ['crew.spawn', 'crew.note', 'crew.end'],
      exchange: { limit: 4, tells: 'home' },
    });

    return { desk, crew, yard, service };
  };

  const current = { parts: buildAll() };

  const first = await startTestHost({
    features: [current.parts.desk.feature, current.parts.crew.feature, current.parts.yard],
    services: [current.parts.service],
    actors: [user, assistant, screen],
    policy: (_wired, input) => {
      const ruling = input.check.kind === 'new' ? rulings.get(input.operation) : undefined;

      return Promise.resolve(ruling ?? allow);
    },
    outbox: (wired, notice) => current.parts.service.outbox(wired, notice),
  });

  const running = { host: first };

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    running.host.write(current.parts.desk.feature, work);

  const tell = (threadID: string, words: string, more: object = {}) =>
    inDesk((tx) =>
      current.parts.desk.threads.deliver(tx.wired, threadID, 'text', {
        key: words,
        value: { text: words, files: [] },
        copies: [],
        wake: true,
        ...more,
      }),
    );

  return {
    outside,
    session,
    script,
    askAbout: (operation: string) => {
      rulings.set(operation, { kind: 'ask', reason: { text: 'check first', credits: [] } });
    },
    cutCrew,
    waitForSends: () =>
      waitFor(() => {
        expect(session.calls).not.toStrictEqual([]);
      }),
    clock: first.clock,
    parts: () => current.parts,
    inDesk,
    tell,
    act: (operation: string, input: unknown) =>
      running.host.capability().actUnchecked(operation, input),

    // Posts as one actor, from one session, as a client does.
    postAs: (actorID: string, words: string, sessionID: string) => {
      const actor = actorID === user.id ? user : screen;

      return running.host.host
        .capability(actor, ['desk.post'], { cause: [{ type: 'desk.session', id: sessionID }] })
        .act('desk.post', { threadID: 'home', words });
    },
    readActivity: async () => {
      const page = await running.host.capability().act('kernel.activity', {});

      return page.kind === 'done' ? page.value.records : [];
    },
    openDesk: (id: string, startedBy?: string) =>
      inDesk((tx) =>
        current.parts.desk.work.open(tx.wired, {
          id,
          name: id,
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        }),
      ),
    beginDesk: (id: string, run: string) =>
      inDesk((tx) => current.parts.desk.begin(tx.wired, id, run)),
    openCrew: (id: string) =>
      running.host.write(current.parts.crew.feature, async (tx) => {
        await current.parts.crew.work.open(tx.wired, {
          id,
          name: id,
          cause: [],
          startedBy: 'home',
        });

        await current.parts.crew.work.begin(tx.wired, id, { run: { type: 'crew.run', id } });
      }),
    inCrewStop: (id: string) =>
      running.host.write(current.parts.crew.feature, (tx) =>
        current.parts.crew.work.stop(tx.wired, id, { leave: 'open' }),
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
    runDesk: () => running.host.runWorker('threads.desk-1'),
    runCrew: () => running.host.runWorker('threads.crew-1'),
    runDue: () => running.host.runWorker('kernel.due'),
    readTranscript: (threadID: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.readTranscript(tx, threadID),
      ),
    readThread: (threadID: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.threads.readThread(tx.wired, threadID),
      ),
    readQuestions: async () => {
      const result = await running.host.capability().act('kernel.questions', { state: 'open' });

      return result.kind === 'done' ? result.value : [];
    },
    approve: async () => {
      const result = await running.host.capability().act('kernel.questions', { state: 'open' });

      const [question] = result.kind === 'done' ? result.value : [];

      if (question?.description.kind !== 'drawn') {
        throw new Error('no question is open');
      }

      return running.host.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },
    putOff: async (laterUntilMs: number) => {
      const result = await running.host.capability().act('kernel.questions', { state: 'open' });

      const [question] = result.kind === 'done' ? result.value : [];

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
    readRecord: (query: RecordQuery) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.work.readRecord(tx.wired, 'home', query),
      ),
    forget: (messageID: string) =>
      inDesk((tx) => current.parts.desk.work.forgetMessage(tx.wired, 'home', messageID)),
    staleProjections: () => seedStaleProjections(running.host.store),
    readClock: () => running.host.clock,
    restart: async () => {
      current.parts = buildAll();

      running.host = await running.host.restart(
        [current.parts.desk.feature, current.parts.crew.feature, current.parts.yard],
        [current.parts.service],
      );
    },
  };
}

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

  expect(first).toMatchObject({ kind: 'accepted', wakes: true });
  expect(repeat).toMatchObject({ ...first, isRepeat: true });
});

test('it answers unknown for no thread, and ended for one that is over', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'task', { leave: 'ended' }));

  const answers = [await ctx.tell('nowhere', 'hello'), await ctx.tell('task', 'hello')];

  expect(answers).toStrictEqual([{ kind: 'unknown' }, { kind: 'ended' }]);
});

test('it starts no step for a message whose source was forgotten, and reads it later as having no value', async () => {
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
    before: 0,
    transcript: ['forgotten', 'heard: hello', 'ok'],
  });
});

test('it keeps a question open until the other thread answers it', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('task');

  const asked = await ctx.tell('home', 'which bed?', { asks: true, from: { thread: 'task' } });

  const readAsking = () => ctx.inDesk((tx) => ctx.parts().desk.work.readAsking(tx.wired, 'task'));

  const before = await readAsking();

  await ctx.tell('task', 'the north one', {
    from: { thread: 'home' },
    answers: asked.kind === 'accepted' ? asked.messageID : '',
  });

  const after = await readAsking();

  expect({ before, after }).toStrictEqual({
    before: [asked.kind === 'accepted' ? asked.messageID : ''],
    after: [],
  });
});

test('it tells a thread that its question will get no answer once the other thread ends', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('task');
  await ctx.tell('task', 'which bed?', { asks: true, from: { thread: 'home' } });
  await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'task', { leave: 'ended' }));
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');
  const asking = await ctx.inDesk((tx) => ctx.parts().desk.work.readAsking(tx.wired, 'home'));

  expect({ transcript, asking }).toStrictEqual({
    transcript: ['never answered', 'ok'],
    asking: [],
  });
});

test('it stops two threads that keep waking each other, and tells the home thread once', async () => {
  const ctx = await setupTest();

  // Each thread answers whatever it hears by writing to the other.
  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID === 'home') {
      return;
    }

    const other = end.threadID === 'a' ? 'b' : 'a';

    await ctx.parts().desk.threads.deliver(tx.wired, other, 'text', {
      key: tx.newID(),
      value: { text: 'and you?', files: [] },
      copies: [],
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
  }).toStrictEqual({
    home: ['the exchange limit', 'ok'],
    turns: 5,
  });
});

test('it starts a new count when the user writes', async () => {
  const ctx = await setupTest();

  ctx.script.turnEnded = async (tx, end) => {
    if (end.threadID !== 'home') {
      const other = end.threadID === 'a' ? 'b' : 'a';

      await ctx.parts().desk.threads.deliver(tx.wired, other, 'text', {
        key: tx.newID(),
        value: { text: 'and you?', files: [] },
        copies: [],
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

  await ctx.tell('a', 'again');
  await ctx.runDesk();

  expect(ctx.script.heard.length - before).toBe(6);
});

test('it runs one step after a stop, which may act, and only for what had begun', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');
  await ctx.runCrew();
  await ctx.inCrewStop('job');
  await ctx.runCrew();

  const job = await ctx.readThread('job');

  expect({ calls: ctx.session.calls, job }).toStrictEqual({
    calls: ['spawn build a shed', 'end session-1'],
    job: { kind: 'crew', state: 'ended' },
  });
});

test('it starts nothing for a message that the stop overtook', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');
  await ctx.inCrewStop('job');
  await ctx.runCrew();

  expect(ctx.session.calls).toStrictEqual([]);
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

  await ctx.inCrewStop('job');

  spawned.resolve('session-1');

  await stepping;

  await ctx.runDue();
  await ctx.runCrew();

  expect(ctx.session.calls).toStrictEqual(['spawn build a shed', 'end session-1']);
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
  await ctx.beginDesk('task', 'run-1');
  await ctx.tell('task', 'dig please');

  const stepping = ctx.runDesk();

  await waitFor(() => {
    expect(ctx.outside.digs).toStrictEqual(['north']);
  });

  await ctx.inDesk((tx) => ctx.parts().desk.work.stop(tx.wired, 'task', { leave: 'ended' }));

  await stepping;

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: dig please', '']);
});

test('it keeps nothing from a step whose run finished under it', async () => {
  const ctx = await setupTest();

  ctx.script.model = async () => {
    await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'task', { leave: 'open' }));

    return { text: 'too late' };
  };

  await ctx.openDesk('task');
  await ctx.beginDesk('task', 'run-1');
  await ctx.tell('task', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello']);
});

test('it ends the turn on an interrupt, keeps the run, and goes on with the next message', async () => {
  const ctx = await setupTest();

  ctx.script.model = (_transcript, signal) => waitForAbort(signal);

  await ctx.openDesk('task');
  await ctx.beginDesk('task', 'run-1');
  await ctx.tell('task', 'hello');

  const stepping = ctx.runDesk();

  await waitFor(() => {
    expect(ctx.script.heard).toHaveLength(1);
  });

  await ctx.inDesk((tx) => ctx.parts().desk.work.interrupt(tx.wired, 'task'));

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
  await ctx.beginDesk('task', 'run-1');
  await ctx.tell('task', 'hello');

  void ctx.runDesk();

  await waitFor(() => {
    expect(ctx.script.heard).toHaveLength(1);
  });

  await ctx.inDesk((tx) => ctx.parts().desk.work.interrupt(tx.wired, 'task'));

  ctx.script.model = buildScript({});

  await ctx.restart();
  await ctx.runDesk();
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello', 'interrupted']);
});

test('it keeps no interrupt for a thread with no turn to end', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('task');
  await ctx.beginDesk('task', 'run-1');
  await ctx.inDesk((tx) => ctx.parts().desk.work.interrupt(tx.wired, 'task'));
  await ctx.tell('task', 'hello');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: hello', 'ok']);
});

test('it begins a run for a message that reaches an open thread between runs', async () => {
  const ctx = await setupTest();

  ctx.script.woken = (tx, threadID) => ctx.parts().desk.begin(tx.wired, threadID, 'run-2');

  await ctx.restart();
  await ctx.openDesk('task');
  await ctx.beginDesk('task', 'run-1');
  await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'task', { leave: 'open' }));
  await ctx.tell('task', 'one more thing');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: one more thing', 'ok']);
});

test('it leaves a message for a resting thread until its next run', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('job');
  await ctx.beginDesk('job', 'run-1');
  await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'job', { leave: 'resting' }));
  await ctx.tell('job', 'for tomorrow');
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  await ctx.beginDesk('job', 'run-2');
  await ctx.runDesk();

  expect({ before, heard: ctx.script.heard }).toStrictEqual({
    before: 0,
    heard: [['heard: for tomorrow']],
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
    if (
      end.text === 'ok' &&
      (await ctx.parts().desk.threads.readThread(tx.wired, end.threadID)) !== null
    ) {
      await ctx.parts().desk.work.finish(tx.wired, end.threadID, { leave: 'open' });
    }
  };

  await ctx.openDesk('task');
  await ctx.beginDesk('task', 'run-1');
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
  await ctx.inDesk((tx) => ctx.parts().desk.work.finish(tx.wired, 'task', { leave: 'ended' }));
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

test('it hears one answer once when a cut step keeps everything in one commit', async () => {
  const ctx = await setupTest();

  ctx.askAbout('crew.spawn');

  await ctx.openDesk('home');
  await ctx.openCrew('job');
  await ctx.tell('job', 'build a shed');

  ctx.cutCrew.isOn = true;

  await ctx.runCrew().catch(() => {});

  ctx.cutCrew.isOn = false;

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

test('it refuses to start when no row names a kind of thread that a feature runs', async () => {
  const desk = buildDesk({ model: buildScript({}) });

  const threading = threads({
    actorID: 'assistant',
    userID: 'user',
    operationsFor: () => [],
    exchange: { limit: 3, tells: 'home' },
  });

  const starting = startTestHost({ features: [desk.feature], services: [threading] });

  await expect(starting).rejects.toThrow(
    'desk runs threads of the kind desk, which no row of the capabilities table names',
  );
});

test('it pages through the record both ways, with what the service told the thread left out', async () => {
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
  const rest = await ctx.readRecord({ after: first[1]?.id, limit: 10 });
  const before = await ctx.readRecord({ before: rest[0]?.id, limit: 1 });
  const newest = await ctx.readRecord({ isNewest: true, limit: 1 });

  const toWords = (page: typeof first) =>
    page.map((message) => [message.sender, text.is(message) ? message.value?.text : 'other']);

  expect([first, rest, before, newest].map((page) => toWords(page))).toStrictEqual([
    [
      ['desk', 'dig please'],
      ['desk', 'ok'],
    ],
    [['desk', 'thanks']],
    [['desk', 'ok']],
    [['desk', 'thanks']],
  ]);
});

test('it keeps the place of a forgotten message, after a rebuild of the tables too', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'the gate code');
  await ctx.tell('home', 'hello');

  const [secret] = await ctx.readRecord({ limit: 10 });
  const forgotten = await ctx.forget(secret?.id ?? '');
  const again = await ctx.forget(secret?.id ?? '');
  const before = await ctx.readRecord({ limit: 10 });

  await ctx.staleProjections();
  await ctx.restart();

  const after = await ctx.readRecord({ limit: 10 });
  const found = await ctx.readRecord({ isForgotten: true, limit: 10 });

  expect([forgotten, again]).toStrictEqual([
    { kind: 'forgotten', sender: 'desk', copies: [] },
    { kind: 'already-forgotten' },
  ]);

  expect(before.map((message) => message.state)).toStrictEqual(['forgotten', 'present']);

  expect(after.map((message) => [message.id, message.state])).toStrictEqual(
    before.map((message) => [message.id, message.state]),
  );

  expect(found.map((message) => message.id)).toStrictEqual([secret?.id ?? '']);
});
