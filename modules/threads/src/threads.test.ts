import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { Actor, Ruling, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { note } from './test-utils/build-desk.ts';
import { buildScript } from './test-utils/build-script.ts';
import { buildCrew, buildDesk, buildYard } from './test-utils/index.ts';
import type { DeskModel, DeskOptions, DeskScope, YardOutside } from './test-utils/index.ts';
import { threads } from './threads.ts';
import type { Message, MessageTypes, Shown, ThreadsTables } from './types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const screen: Actor = { id: 'screen', label: 'Wall screen' };

  const outside: Omit<YardOutside, 'plant'> & { digs: string[]; fetches: string[] } = {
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
    taken: Message[];
    turnEnded?: DeskOptions['turnEnded'];
    at?: DeskOptions['at'];
  } = { model: buildScript({}), heard: [], taken: [] };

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
      onTaken: (message) => {
        script.taken.push(message);
      },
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
      plant: () => {},
    });

    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) =>
        kind === 'desk' ? ['yard.dig', 'yard.fetch', 'yard.plant'] : ['crew.spawn', 'crew.note'],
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
      current.parts.desk.messages.deliver(tx.wired, threadID, 'text', {
        key: words,
        value: { text: words },
        copies: [],
        wake: true,
        ...more,
      }),
    );

  const readOpenQuestions = async () => {
    const result = await running.host.capability().act('kernel.questions', { state: 'open' });

    return result.kind === 'done' ? result.value : [];
  };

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
    pause: () => running.host.capability().act('kernel.pause', {}),
    resume: () => running.host.capability().act('kernel.resume', {}),
    holdThread: (threadID: string) =>
      running.host.write(current.parts.service.owner, (tx) =>
        tx.hold({ type: 'threads.thread', id: threadID }, 'the user is reading it'),
      ),
    openDesk: (id: string, startedBy?: string) =>
      inDesk((tx) =>
        current.parts.desk.work.open(tx.wired, {
          id,
          name: id,
          cause: [],
          ...(startedBy === undefined ? {} : { startedBy }),
        }),
      ),
    finishDesk: (id: string, leave: 'open' | 'ended') =>
      inDesk((tx) => current.parts.desk.work.finish(tx.wired, id, { leave })),
    openCrew: (id: string) =>
      running.host.write(current.parts.crew.feature, (tx) =>
        current.parts.crew.work.open(tx.wired, { id, name: id, cause: [], startedBy: 'home' }),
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
    runDesk: () => running.host.runWorker('threads.desk-1'),
    runCrew: () => running.host.runWorker('threads.crew-1'),
    runDue: () => running.host.runWorker('kernel.due'),
    readTranscript: (threadID: string) =>
      running.host.read(current.parts.desk.feature, (tx) =>
        current.parts.desk.readTranscript(tx, threadID),
      ),
    approve: async () => {
      const [question] = await readOpenQuestions();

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

  await ctx.tell('task', 'the north one', {
    from: { thread: 'home' },
    answers: asked.kind === 'accepted' ? asked.messageID : '',
  });

  await ctx.finishDesk('home', 'ended');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('task');

  expect(transcript).toStrictEqual(['heard: the north one', 'ok']);
});

test('it tells a thread that its question will get no answer once the other thread ends', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.openDesk('task');
  await ctx.tell('task', 'which bed?', { asks: true, from: { thread: 'home' } });
  await ctx.finishDesk('task', 'ended');
  await ctx.runDesk();

  const transcript = await ctx.readTranscript('home');

  expect(transcript).toStrictEqual(['never answered', 'ok']);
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
      copies: [],
      wake: true,
    }),
  );

  await ctx.runDesk();

  const waiting = await ctx.readWaiting('home');

  expect({ heard: ctx.script.heard, waiting }).toStrictEqual({ heard: [], waiting: 0 });
});

test('it gives a step the type that declared a message', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');

  await ctx.inDesk((tx) =>
    ctx.parts().desk.messages.deliver(tx.wired, 'home', 'note', {
      key: 'peas',
      value: { words: 'water the peas', dueAtMs: 5000 },
      copies: [],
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

test('it hands formatWords the value as a model reads it, with a number as text too', () => {
  expectTypeOf<Shown<{ dueAtMs: number; tags: string[] }>>().toEqualTypeOf<{
    readonly dueAtMs: number | string;
    readonly tags: readonly string[];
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

test('it starts no step while nixie is paused, and steps once it resumes', async () => {
  const ctx = await setupTest();

  await ctx.openDesk('home');
  await ctx.tell('home', 'hello');
  await ctx.pause();
  await ctx.runDesk();

  const before = ctx.script.heard.length;

  await ctx.resume();
  await ctx.runDesk();

  expect({ before, heard: ctx.script.heard }).toStrictEqual({
    before: 0,
    heard: [['heard: hello']],
  });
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

  await ctx.inDesk((tx) =>
    ctx.parts().desk.messages.deliver(tx.wired, 'job', 'text', {
      key: 'shed',
      value: { text: 'build a shed' },
      copies: [],
      wake: true,
    }),
  );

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

test('it refuses to start when no row names a kind of thread that a feature runs', async () => {
  const desk = buildDesk({ model: buildScript({}) });
  const service = threads.create({ actorID: 'assistant', userID: 'user', operationsFor: () => [] });
  const starting = startTestHost({ features: [desk.feature], services: [service] });

  await expect(starting).rejects.toThrow(
    'desk runs threads of the kind desk, which no row of the capabilities table names',
  );
});

test('it refuses to start beside a feature that takes the short ID prefix of a message', async () => {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: { letter: { shortIDPrefix: 'msg' } },
    migrations: [],
  });

  const mail = kit.feature({ operations: {} });
  const service = threads.create({ actorID: 'assistant', userID: 'user', operationsFor: () => [] });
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
  const service = threads.create({ actorID: 'assistant', userID: 'user', operationsFor: () => [] });

  const host = await startTestHost({ features: [mail], services: [service] });

  const delivering = host.write(mail, (tx) =>
    kit.uses.threads.deliver(tx.wired, 'home', 'letter', {
      key: 'one',
      value: { words: 'hello' },
      copies: [],
      wake: true,
    }),
  );

  await expect(delivering).rejects.toThrow('mail declares no message type letter');
});
