import { expect, onTestFinished, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { AGENT_THREAD_TYPE } from '../constants.ts';
import type {
  ContextSource,
  ModelEvent,
  ModelProvider,
  RequestEnded,
  Thread,
  ToolOutcome,
  TurnEnded,
} from '../types.ts';
import { modelLoop } from './model-loop.ts';
import { readThreadRecords } from './state/read-thread-records.ts';
import { buildScriptedProvider } from './test-utils/build-scripted-provider.ts';
import type { ScriptedReply } from './test-utils/build-scripted-provider.ts';
import type { ScriptedTool } from './test-utils/build-scripted-surface.ts';
import { buildNoteTool, buildScriptedSurface } from './test-utils/build-scripted-surface.ts';
import { createLeadingTestIDs } from './test-utils/create-leading-test-ids.ts';
import { createStubChat } from './test-utils/create-stub-chat.ts';
import type { ThreadExtras } from './test-utils/create-stub-chat.ts';
import { formatClockText } from './time/format-clock-text.ts';
import type { LoopModel, LoopSettings, LoopUpdate } from './types.ts';

interface LoopWiring extends Omit<ThreadExtras, 'threadID'> {
  readonly tasks?: readonly ThreadExtras[];
  readonly tools?: readonly ScriptedTool[];
  readonly context?: readonly ContextSource[];
  readonly settings?: Partial<LoopSettings>;

  // Whether the loop's workers run on the manual clock, or only when the test runs the work.
  readonly workers?: 'running' | 'manual';

  // How many slots the pool of tasks has.
  readonly slots?: number;

  // Picks each thread's model, given the scripted provider, in place of the one fixed provider.
  readonly modelFor?: (thread: Thread, provider: ModelProvider) => Promise<LoopModel | null>;
}

async function setupTest(wiring: LoopWiring = {}) {
  const scripted = buildScriptedProvider();
  const surface = buildScriptedSurface(wiring.tools ?? []);
  const ends: RequestEnded[] = [];
  const updates: LoopUpdate[] = [];

  const extras: ThreadExtras = {
    ...wiring,
    threadID: 'chat',
    requestEnded: (end) => {
      ends.push(end);

      return wiring.requestEnded?.(end) ?? 'go-on';
    },
  };

  const createParts = () => {
    const chat = createStubChat([extras, ...(wiring.tasks ?? [])]);
    const modelFor = wiring.modelFor;

    const loop = modelLoop({
      ...(modelFor === undefined
        ? { provider: scripted.provider }
        : { modelFor: (thread: Thread) => modelFor(thread, scripted.provider) }),
      threads: chat.threads.filter((thread) => thread.threadID === 'chat'),
      pools: [
        {
          ...chat.pool(
            'tasks',
            (wiring.tasks ?? []).map((task) => task.threadID),
          ),
          slots: wiring.slots ?? 1,
        },
      ],
      tools: surface.tools,
      system: 'You are a helpful assistant.',
      timeZone: 'UTC',
      ownerName: 'Robin',
      ...(wiring.context === undefined ? {} : { context: wiring.context }),
      ...(wiring.settings === undefined ? {} : { settings: wiring.settings }),
      onUpdate: (update) => {
        updates.push(update);
      },
    });

    return { chat, loop };
  };

  let parts = createParts();

  let host = await startTestHost({
    features: [parts.chat.feature, parts.loop.feature],
    ids: createLeadingTestIDs(),
    workers: wiring.workers ?? 'manual',
  });

  const bind = () => {
    const current = host;
    const chat = parts.chat;

    chat.bind({
      capability: current.capability(),
      read: (work) => current.read(chat.feature, work),
      write: (work) => current.write(chat.feature, work),
    });
  };

  bind();

  await waitForQuiet();

  return {
    requests: scripted.requests,
    uses: surface.uses,
    ends,
    updates,
    script: scripted.push,
    say: (text: string) => parts.chat.say('chat', text),
    post: (threadID: string, text: string) => parts.chat.say(threadID, text),
    deliverAs: (sender: string, messageType: string, text: string, marks: readonly string[] = []) =>
      parts.chat.deliverAs({ threadID: 'chat', sender, messageType, text, marks }),
    readLines: (threadID = 'chat') => parts.chat.readLines(threadID),
    readMeter: (threadID = 'chat') => parts.chat.readMeter(threadID),
    runWork: () => host.runWorker('agent.thread-chat'),
    pause: () => host.capability().act('kernel.pause', {}),
    letThrough: () =>
      host.capability().act('kernel.resume', { only: { type: AGENT_THREAD_TYPE, id: 'chat' } }),
    recordStatements: () => host.store.recordStatements(),
    readPurposes: async (threadID = 'chat') => {
      const records = await host.read(parts.loop.feature, (tx) => readThreadRecords(tx, threadID));

      return records.flatMap((record) =>
        record.kind === 'request-started' ? [record.purpose] : [],
      );
    },
    runTasks: (slot = 1) => host.runWorker(`agent.pool-tasks-${String(slot)}`),
    interrupt: (threadID = 'chat') => host.capability().actByName('agent.interrupt', { threadID }),
    readTranscript: async () => {
      const read = await host.capability().act('agent.transcript', { threadID: 'chat' });

      invariant(read.kind === 'done', 'the transcript read was refused');

      return read.value;
    },
    wake: (key: string, text: string) =>
      host.write(parts.chat.feature, (tx) =>
        parts.loop.runtime.wake(tx.wired, { threadID: 'chat', key, text }),
      ),
    readIdleSinceMs: () =>
      host.write(parts.chat.feature, (tx) => parts.loop.runtime.readIdleSinceMs(tx.wired, 'chat')),
    nowMs: () => host.clock.now(),
    forgetMessage: (messageID: string) =>
      host.write(parts.chat.feature, (tx) => tx.forget({ type: 'chat.message', id: messageID })),
    eraseTranscript: (threadID: string) =>
      host.write(parts.chat.feature, (tx) =>
        parts.loop.runtime.eraseTranscript(tx.wired, threadID),
      ),
    appendImported: (kind: string, clear: JsonObject, payload: JsonObject) =>
      host.write(parts.loop.feature, (tx) =>
        tx.append({
          kind: `agent.${kind}`,
          subject: { type: AGENT_THREAD_TYPE, id: 'chat' },
          clear,
          payload,
        }),
      ),
    advance: (durationMs: number) => {
      host.clock.advance(durationMs);
    },
    readRecords: (threadID = 'chat') =>
      host.read(parts.loop.feature, (tx) => readThreadRecords(tx, threadID)),
    restart: async () => {
      parts = createParts();

      host = await host.restart([parts.chat.feature, parts.loop.feature]);

      bind();
    },
  };
}

test("it answers the owner's message, delivers the reply and sends the owner's message framed with its time", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello, Robin.' });

  await ctx.say('Hi.');
  await ctx.runWork();

  expect({ lines: await ctx.readLines(), sent: ctx.requests[0]?.messages }).toStrictEqual({
    lines: [
      { from: 'owner', text: 'Hi.', isFinal: false },
      { from: 'assistant', text: 'Hello, Robin.', isFinal: true },
    ],
    sent: [
      {
        role: 'user',
        text: expect.stringMatching(
          /^<owner-message id="msg_[a-z0-9]+" from="Robin" sent="Thu 1 Jan, 00:00, UTC">\nHi\.\n<\/owner-message>$/u,
        ),
      },
    ],
  });
});

test("it answers the owner's message while nixie is paused", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello, Robin.' });

  await ctx.pause();
  await ctx.say('Hi.');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect(lines.map((line) => line.text)).toStrictEqual(['Hi.', 'Hello, Robin.']);
});

test("it frames a delivered message in v1's element for its type", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  await ctx.deliverAs('reminders', 'reminder', 'Dentist at 9.');
  await ctx.runWork();

  expect(ctx.requests[0]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="reminder" id="[\da-f]{12}" at="Thu 1 Jan, 00:00, UTC">\nDentist at 9\.\n<\/system-message id="[\da-f]{12}">$/u,
      ),
    },
  ]);
});

test('it sends the next message on the same transcript and leaves its own reply out of the inbox', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Tea it is.' });

  await ctx.say('Hi.');
  await ctx.runWork();
  await ctx.say('Tea?');
  await ctx.runWork();

  expect(ctx.requests[1]?.messages.map((message) => message.role)).toStrictEqual([
    'user',
    'assistant',
    'user',
  ]);
});

test("it runs a tool use through the thread's surface and sends its result back", async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { text: 'Saving it. ', calls: [{ name: 'notes_write', input: { text: 'rope' } }] },
    { text: 'Saved.' },
  );

  await ctx.say('Note rope.');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    uses: ctx.uses.map((use) => [use.name, use.input]),
    result: ctx.requests[1]?.messages.at(-1),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    uses: [['notes_write', { text: 'rope' }]],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'notes_write',
      isError: false,
      text: 'Saved note n1: {"text":"rope"}',
    },
    lines: ['Note rope.', 'Saving it.', 'Saved.'],
  });
});

test('it sends each answer back with its own call input when two answers of a turn use one call ID', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { calls: [{ id: 'call-1', name: 'notes_write', input: { text: 'rope' } }] },
    { calls: [{ id: 'call-1', name: 'notes_write', input: { text: 'twine' } }] },
    { text: 'Saved both.' },
  );

  await ctx.say('Note rope, then twine.');
  await ctx.runWork();

  const sent = ctx.requests[2]?.messages
    .slice(1)
    .map((message) =>
      message.role === 'assistant'
        ? message.content.flatMap((block) => (block.type === 'call' ? [block.input] : []))
        : message.text,
    );

  expect(sent).toStrictEqual([
    [{ text: 'rope' }],
    'Saved note n1: {"text":"rope"}',
    [{ text: 'twine' }],
    'Saved note n1: {"text":"twine"}',
  ]);
});

test("it hands the thread each request's end once, across a restart, and ends the turn at the thread's limit", async () => {
  const ctx = await setupTest({
    tools: [buildNoteTool()],
    requestEnded: (end) => (end.isAnswered ? 'limit' : 'go-on'),
  });

  ctx.script({
    text: 'Saving. ',
    calls: [{ name: 'notes_write', input: { text: 'rope' } }],
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
  });

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.restart();
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    ends: ctx.ends.map((end) => [
      end.purpose,
      end.isAnswered,
      end.usage?.outputTokens,
      end.source?.model,
    ]),
    uses: ctx.uses.length,
    requests: ctx.requests.length,
    lines: lines.map((line) => line.text),
    turnEnd: records.flatMap((record) => (record.kind === 'turn-ended' ? [record.outcome] : [])),
  }).toStrictEqual({
    ends: [['turn', true, 5, 'scripted']],
    uses: 0,
    requests: 1,
    lines: ['Note rope.', 'Saving.'],
    turnEnd: ['limit'],
  });
});

test('it gives a context source the marks it gave on the transcript, after a restart too', async () => {
  const queries: (readonly string[])[] = [];

  const context: ContextSource = (query) => {
    queries.push(query.givenMarks);

    return Promise.resolve([
      {
        title: 'Pinned',
        text: 'Robin likes tea.',
        sources: [{ type: 'memory.item', id: 'k3f9' }],
        marks: ['memory:k3f9@1'],
      },
    ]);
  };

  const ctx = await setupTest({ context: [context] });

  ctx.script({ text: 'Hello.' }, { text: 'Tea.' });

  await ctx.say('Hi.');
  await ctx.runWork();
  await ctx.restart();
  await ctx.say('Tea?');
  await ctx.runWork();

  expect(queries).toStrictEqual([[], ['memory:k3f9@1']]);
});

test("it wakes the idle thread with the owner's local time once the wait has passed", async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: (nowMs) => formatClockText(nowMs, 'UTC') },
  });

  ctx.script({ text: 'Hello.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(899_999);

  await ctx.runWork();

  const early = ctx.requests.length;

  ctx.advance(1);

  await ctx.runWork();

  expect({ early, woke: ctx.requests[1]?.messages.at(-1) }).toStrictEqual({
    early: 1,
    woke: { role: 'user', text: "It's 00:15." },
  });
});

test('it ends a tool use that a restart cut as unknown, never runs it again, and tells the model', async () => {
  const entered = Promise.withResolvers<void>();
  const held = Promise.withResolvers<ToolOutcome>();

  const ctx = await setupTest({
    tools: [
      {
        name: 'mail_send',
        description: 'Sends a mail.',
        inputSchema: { type: 'object' },
        answer: () => {
          entered.resolve();

          return held.promise;
        },
      },
    ],
  });

  ctx.script(
    { text: 'Sending. ', calls: [{ name: 'mail_send', input: { to: 'sam' } }] },
    { text: 'It may not have gone.' },
  );

  await ctx.say('Mail Sam.');

  const cut = ctx.runWork();

  onTestFinished(async () => {
    held.resolve({
      kind: 'stopped',
      text: 'nixie stopped.',
      isError: true,
      sources: [],
      isPrivate: false,
    });

    await Promise.allSettled([cut]);
  });

  await entered.promise;

  await ctx.restart();
  await ctx.runWork();

  expect({
    uses: ctx.uses.length,
    result: ctx.requests[1]?.messages.at(-1),
    pending: Bun.peek.status(cut),
  }).toStrictEqual({
    uses: 1,
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'mail_send',
      isError: true,
      text: 'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.',
    },
    pending: 'pending',
  });
});

test('it ends a model request that a restart cut as interrupted and answers once on the next start', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      text: 'Half an answer',
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'The whole answer.' },
  );

  await ctx.say('Hi.');

  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  await ctx.restart();
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    lines: lines.map((line) => line.text),
    requestEnds: records.flatMap((record) =>
      record.kind === 'request-ended' ? [record.outcome] : [],
    ),
  }).toStrictEqual({
    lines: ['Hi.', 'The whole answer.'],
    requestEnds: ['interrupted'],
  });
});

test('it stops a streaming request on an interrupt, posts nothing, and answers the next message', async () => {
  const entered = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      text: 'A long story about ',
      gate: Promise.withResolvers<void>().promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'Short answer.' },
  );

  await ctx.say('Tell me a long story.');

  const streaming = ctx.runWork();

  await entered.promise;

  const interrupted = await ctx.interrupt();

  await streaming;

  await ctx.say('Something short then.');
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    interrupted,
    lines: lines.map((line) => line.text),
    outcomes: records.flatMap((record) => (record.kind === 'turn-ended' ? [record.outcome] : [])),
  }).toStrictEqual({
    interrupted: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [{ type: 'agent.thread', id: 'chat' }],
      value: { kind: 'interrupted' },
    },
    lines: ['Tell me a long story.', 'Something short then.', 'Short answer.'],
    outcomes: ['interrupted', 'finished'],
  });
});

test('it fails the turn on a refused credential and tells the owner how to get past it', async () => {
  const ctx = await setupTest({ keepsRetrying: true });

  ctx.script({ fail: { error: 'auth', detail: 'invalid key' } });

  await ctx.say('Hello?');
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    lines: lines.map((line) => line.text),
    outcomes: records.flatMap((record) => (record.kind === 'turn-ended' ? [record.outcome] : [])),
  }).toStrictEqual({
    lines: [
      'Hello?',
      'nixie could not answer: the model provider refused the credential. Check the model key, then write again.',
    ],
    outcomes: ['failed'],
  });
});

test('it waits out the retry delay after a rate limit, then sends the request again', async () => {
  const ctx = await setupTest({ settings: { retryDelayMs: 5000 } });

  ctx.script({ fail: { error: 'rate_limit', detail: 'slow down' } }, { text: 'Here now.' });

  await ctx.say('Are you there?');
  await ctx.runWork();
  await ctx.runWork();

  const early = ctx.requests.length;

  ctx.advance(5000);

  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({ early, sent: ctx.requests.length, lines: lines.map((line) => line.text) }).toStrictEqual(
    {
      early: 1,
      sent: 2,
      lines: ['Are you there?', 'Here now.'],
    },
  );
});

test('it gives the turn the context a source returns, once', async () => {
  const ctx = await setupTest({
    context: [
      (query) =>
        Promise.resolve([
          { title: 'Memory', text: `Robin likes blue. Asked: ${query.text}`, sources: [] },
        ]),
    ],
  });

  ctx.script({ text: 'Blue it is.' });

  await ctx.say('Pick a colour.');
  await ctx.runWork();

  expect(ctx.requests[0]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringContaining('## Memory\n\nRobin likes blue. Asked: Pick a colour.'),
    },
    {
      role: 'user',
      text: expect.stringContaining('sent="Thu 1 Jan, 00:00, UTC">\nPick a colour.'),
    },
  ]);
});

test('it rebuilds the transcript for a request refused for its size and answers the turn on it, with no summary asked for', async () => {
  const ctx = await setupTest({
    tools: [buildNoteTool()],
    context: [
      () => Promise.resolve([{ title: 'Memory', text: 'Robin shops on Saturdays.', sources: [] }]),
    ],
  });

  ctx.script(
    { text: 'Good morning.' },
    { calls: [{ name: 'notes_write', input: { text: 'a very long price list' } }] },
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'It opens at eight.' },
  );

  await ctx.appendImported(
    'compacted',
    { turnID: null, requestID: null },
    { summary: 'Robin keeps bees.' },
  );

  await ctx.say('Morning.');
  await ctx.runWork();
  await ctx.say('When does the market open?');
  await ctx.say('And where is it?');
  await ctx.runWork();

  const lines = await ctx.readLines();
  const purposes = await ctx.readPurposes();

  expect({
    purposes,
    rebuilt: ctx.requests[3]?.messages,
    last: lines.at(-1)?.text,
  }).toStrictEqual({
    purposes: ['turn', 'turn', 'turn', 'turn'],
    rebuilt: [
      { role: 'user', text: expect.stringContaining('Robin keeps bees.') },
      {
        role: 'user',
        text: expect.stringMatching(
          /Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn\. Earlier history is in the event log\. These are the recent messages of this thread, oldest first:[^]*Morning\.[^]*Good morning\./u,
        ),
      },
      { role: 'user', text: expect.stringContaining('Robin shops on Saturdays.') },
      { role: 'user', text: expect.stringContaining('When does the market open?') },
      { role: 'user', text: expect.stringContaining('And where is it?') },
    ],
    last: 'It opens at eight.',
  });
});

test('it reads the context again for a rebuilt transcript, which holds that copy alone', async () => {
  let reads = 0;

  const ctx = await setupTest({
    context: [
      () => {
        reads += 1;

        return Promise.resolve([{ title: 'Memory', text: `Read ${String(reads)}.`, sources: [] }]);
      },
    ],
  });

  ctx.script(
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'It opens at eight.' },
  );

  await ctx.say('When does the market open?');
  await ctx.runWork();

  expect(ctx.requests[1]?.messages).toStrictEqual([
    { role: 'user', text: expect.stringContaining('Your context was rebuilt') },
    { role: 'user', text: expect.stringContaining('## Memory\n\nRead 2.') },
    { role: 'user', text: expect.stringContaining('When does the market open?') },
  ]);
});

test('it carries up to 30,000 tokens of recent messages into the transcript a forget rebuilds', async () => {
  const ctx = await setupTest();

  const long = 'a row of beans, '.repeat(5500);

  ctx.script({ text: 'Noted.' }, { text: 'Noted too.' }, { text: 'Done.' });

  await ctx.say(`Plant these: ${long}`);
  await ctx.runWork();

  const secret = await ctx.say('My locker code is QX7ZK.');

  await ctx.runWork();
  await ctx.forgetMessage(secret);
  await ctx.say('Carry on.');
  await ctx.runWork();

  expect(ctx.requests[2]?.messages[0]).toStrictEqual({
    role: 'user',
    text: expect.stringContaining(`Plant these: ${long}`),
  });
});

test('it carries every message of the open turn whole into a rebuilt transcript, past the budget for recent messages', async () => {
  const ctx = await setupTest({ settings: { rebuildTokens: 10 } });

  const long = `Plant these: ${'a row of beans, '.repeat(40)}the end.`;

  ctx.script({ fail: { error: 'overflow', detail: 'prompt is too long' } }, { text: 'Planted.' });

  await ctx.say(long);
  await ctx.runWork();

  expect(ctx.requests[1]?.messages).toStrictEqual([
    { role: 'user', text: expect.stringContaining('Your context was rebuilt') },
    { role: 'user', text: expect.stringContaining(long) },
  ]);
});

test('it rebuilds for a forget first when a refusal for size waits at the same moment', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Noted.' });

  const secret = await ctx.say('My locker code is QX7ZK.');

  await ctx.runWork();

  ctx.script(
    {
      fail: { error: 'overflow', detail: 'prompt is too long' },
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'At eight.' },
  );

  await ctx.say('When does the market open?');

  const work = ctx.runWork();

  await entered.promise;

  await ctx.forgetMessage(secret);

  gate.resolve();

  await work;

  const records = await ctx.readRecords();

  expect(
    records.flatMap((record) => (record.kind === 'renewed' ? [record.reason] : [])),
  ).toStrictEqual(['forget']);
});

test.each([
  { thread: 'conversation', threadID: 'chat', run: 'runWork' },
  { thread: 'task', threadID: 'prices', run: 'runTasks' },
] as const)(
  'it ends the turn of a $thread and says why when the rebuilt transcript is refused for its size too, and answers the next message',
  async (row) => {
    const ctx = await setupTest({
      keepsRetrying: true,
      requestLimit: null,
      tasks: [{ threadID: 'prices', requestLimit: 2 }],
    });

    ctx.script(
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
    );

    await ctx.post(row.threadID, 'Hi.');
    await ctx[row.run]();
    await ctx[row.run]();

    const refused = await ctx.readPurposes(row.threadID);

    ctx.script({ text: 'Hello again.' });

    await ctx.post(row.threadID, 'Still there?');
    await ctx[row.run]();

    const lines = await ctx.readLines(row.threadID);

    expect({ refused, lines: lines.map((line) => line.text) }).toStrictEqual({
      refused: ['turn', 'turn'],
      lines: [
        'Hi.',
        "The newest message or tool result is larger than the model's context window, which is 200000 tokens. Choose a model with a larger window, or forget the oversized record.",
        'Still there?',
        'Hello again.',
      ],
    });
  },
);

test.each([
  { title: 'gave the thread a model with a larger window', nextWindow: 1_000_000 },
  { title: 'took the model from the thread', nextWindow: null },
])(
  'it names the window that the refused request had when the owner $title while it ran',
  async (row) => {
    const chosen: { window: number | null } = { window: 50_000 };

    const ctx = await setupTest({
      modelFor: (_thread, provider) => {
        const window = chosen.window;
        const model = window === null ? null : { provider, contextWindow: window };

        return Promise.resolve(model);
      },
    });

    ctx.script(
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
      {
        fail: { error: 'overflow', detail: 'prompt is too long' },
        when: () => {
          chosen.window = row.nextWindow;

          return true;
        },
      },
    );

    await ctx.say('Hi.');
    await ctx.runWork();

    const lines = await ctx.readLines();

    expect(lines.map((line) => line.text)).toStrictEqual([
      'Hi.',
      "The newest message or tool result is larger than the model's context window, which is 50000 tokens. Choose a model with a larger window, or forget the oversized record.",
    ]);
  },
);

test.each<{ title: string; failure: ScriptedReply }>([
  { title: 'a server error', failure: { fail: { error: 'server_error', detail: 'down' } } },
  { title: 'an answer with no summary', failure: { text: '' } },
  {
    title: 'an invalid request',
    failure: { fail: { error: 'invalid_request', detail: 'bad' } },
  },
  {
    title: 'a refusal for its size',
    failure: { fail: { error: 'overflow', detail: 'prompt is too long' } },
  },
])(
  'it answers on the transcript it has when the compaction at the threshold ends with $title, and compacts again in the next turn',
  async (row) => {
    const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

    const ctx = await setupTest({
      settings: { contextWindow: 1000, compactionThreshold: 0.8, summaryTokens: 100 },
    });

    ctx.script(
      { text: 'Hello.', usage },
      row.failure,
      { text: 'Green tea.', usage },
      { text: 'Robin likes green tea.' },
      { text: 'Goodbye.' },
    );

    await ctx.say('Hi.');
    await ctx.runWork();
    await ctx.say('Which tea?');
    await ctx.runWork();
    await ctx.say('Bye.');
    await ctx.runWork();

    const purposes = await ctx.readPurposes();
    const lines = await ctx.readLines();

    expect({
      purposes,
      sent: ctx.requests[2]?.messages.map((message) => message.role),
      lines: lines.map((line) => line.text),
    }).toStrictEqual({
      purposes: ['turn', 'compaction', 'turn', 'compaction', 'turn'],
      sent: ['user', 'assistant', 'user'],
      lines: ['Hi.', 'Hello.', 'Which tea?', 'Green tea.', 'Bye.', 'Goodbye.'],
    });
  },
);

test.each<{ title: string; last: ScriptedReply; text: string }>([
  { title: 'answers', last: { text: 'Green tea.' }, text: 'Green tea.' },
  {
    title: 'says the transcript is too large',
    last: { fail: { error: 'overflow', detail: 'prompt is too long' } },
    text: "The newest message or tool result is larger than the model's context window, which is 200000 tokens. Choose a model with a larger window, or forget the oversized record.",
  },
])(
  'it rebuilds once and $title when the compaction at the threshold fails and the turn is then refused for its size',
  async (row) => {
    const usage = {
      inputTokens: 170_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 10,
    };

    const ctx = await setupTest();

    ctx.script(
      { text: 'Hello.', usage },
      { fail: { error: 'server_error', detail: 'down' } },
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
      row.last,
    );

    await ctx.say('Hi.');
    await ctx.runWork();
    await ctx.say('Which tea?');
    await ctx.runWork();

    const records = await ctx.readRecords();
    const purposes = await ctx.readPurposes();
    const lines = await ctx.readLines();

    expect({
      purposes,
      renewals: records.flatMap((record) => (record.kind === 'renewed' ? [record.reason] : [])),
      last: lines.at(-1)?.text,
    }).toStrictEqual({
      purposes: ['turn', 'compaction', 'turn', 'turn'],
      renewals: ['overflow'],
      last: row.text,
    });
  },
);

test('it ends a task at its request limit when each rebuilt request calls the same tool and overflows again', async () => {
  const ends: TurnEnded[] = [];

  const ctx = await setupTest({
    tools: [buildNoteTool()],
    settings: { maxRequestsPerTurn: 5 },
    tasks: [
      {
        threadID: 'prices',
        turnEnded: (end) => {
          ends.push(end);
        },
      },
    ],
  });

  const call: ScriptedReply = { calls: [{ name: 'notes_write', input: { text: 'price list' } }] };
  const refusal: ScriptedReply = { fail: { error: 'overflow', detail: 'prompt is too long' } };

  ctx.script(call, refusal, call, refusal, call, refusal, call);

  await ctx.post('prices', 'Read the price list.');
  await ctx.runTasks();

  expect({ sent: ctx.requests.length, ends }).toStrictEqual({
    sent: 5,
    ends: [{ turnID: expect.any(String), outcome: 'limit' }],
  });
});

test.each([
  {
    title: 'the last error of its provider',
    keepsRetrying: false,
    settings: {},
    replies: [{ fail: { error: 'invalid_request', detail: 'max_tokens is too large' } }],
    text: 'nixie could not answer: the model provider refused the request (invalid_request). Its error: max_tokens is too large',
  },
  {
    title: 'what to fix when the provider refuses the account',
    keepsRetrying: true,
    settings: {},
    replies: [{ fail: { error: 'billing', detail: 'the card is out of credit' } }],
    text: 'nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account. Its error: the card is out of credit',
  },
  {
    title: 'what to fix when the provider has no such model',
    keepsRetrying: true,
    settings: {},
    replies: [{ fail: { error: 'model_not_found', detail: 'no model is named fern' } }],
    text: 'nixie could not answer: the model provider has no such model. Check the configured model. Its error: no model is named fern',
  },
  {
    title: 'what to fix when the provider refuses the key',
    keepsRetrying: true,
    settings: {},
    replies: [{ fail: { error: 'auth', detail: 'the key is unknown' } }],
    text: 'nixie could not answer: the model provider refused the credential. Check the model key. Its error: the key is unknown',
  },
  {
    title: 'the newest of several errors',
    keepsRetrying: false,
    settings: { unansweredLimit: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
    replies: [
      { fail: { error: 'auth', detail: 'the key is unknown' } },
      { fail: { error: 'server_error', detail: 'the oven is cold' } },
    ],
    text: 'nixie could not answer: the model did not answer 2 requests in a row. Its error: the oven is cold',
  },
  {
    title: 'the memory limit once, when its sandbox was killed for memory',
    keepsRetrying: false,
    settings: { unansweredLimit: 1 },
    replies: [
      { fail: { error: 'guest', detail: 'the guest ran out of memory in its 512 MiB sandbox' } },
    ],
    text: 'nixie could not answer: the guest ran out of memory in its 512 MiB sandbox. Its error: none',
  },
] as const)(
  'it gives a thread that words its own failures $title, and no advice to write again',
  async (row) => {
    const ctx = await setupTest({
      settings: row.settings,
      tasks: [
        {
          threadID: 'prices',
          keepsRetrying: row.keepsRetrying,
          renderFailure: (failure) => `${failure.text} Its error: ${failure.lastError ?? 'none'}`,
        },
      ],
    });

    ctx.script(...row.replies);

    await ctx.post('prices', 'Read the price list.');
    await ctx.runTasks();

    const lines = await ctx.readLines('prices');

    expect(lines.at(-1)?.text).toBe(row.text);
  },
);

test('it stops a conversation that rebuilds again and again at an interrupt between two rebuilds', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest({
    keepsRetrying: true,
    requestLimit: null,
    tools: [buildNoteTool()],
  });

  const call: ScriptedReply = { calls: [{ name: 'notes_write', input: { text: 'price list' } }] };
  const refusal: ScriptedReply = { fail: { error: 'overflow', detail: 'prompt is too long' } };

  ctx.script(call, refusal, call, refusal, {
    ...call,
    gate: gate.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.say('Read the price list.');

  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  await ctx.interrupt();

  await work;

  const records = await ctx.readRecords();

  expect({
    sent: ctx.requests.length,
    renewals: records.flatMap((record) => (record.kind === 'renewed' ? [record.reason] : [])),
    ends: records.flatMap((record) => (record.kind === 'turn-ended' ? [record.outcome] : [])),
  }).toStrictEqual({ sent: 5, renewals: ['overflow', 'overflow'], ends: ['interrupted'] });
});

test.each([
  {
    title: 'the memory limit after its sandbox was killed for memory',
    detail: 'the guest ran out of memory in its 512 MiB sandbox',
    text: 'nixie could not answer: the guest ran out of memory in its 512 MiB sandbox. Write again to retry.',
  },
  {
    title: 'how many requests went unanswered after another sandbox failure',
    detail: 'no provider guest started: connect ECONNREFUSED 10.0.0.7:8443',
    text: 'nixie could not answer: the model did not answer 3 requests in a row. Write again to retry.',
  },
  {
    title: "nothing of an error's own message that quotes the memory limit",
    detail: 'no provider guest started: the guest ran out of memory in its 512 MiB sandbox',
    text: 'nixie could not answer: the model did not answer 3 requests in a row. Write again to retry.',
  },
])('it tells the owner $title when the turn ends unanswered', async (row) => {
  const ctx = await setupTest({
    keepsRetrying: true,
    requestLimit: null,
    settings: { retryDelayMs: 1000, maxRetryDelayMs: 1000 },
  });

  const failure: ScriptedReply = { fail: { error: 'guest', detail: row.detail } };

  ctx.script(failure, failure, failure);

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(1000);

  await ctx.runWork();

  ctx.advance(1000);

  await ctx.runWork();

  const lines = await ctx.readLines();

  expect(lines.map((line) => line.text)).toStrictEqual(['Hi.', row.text]);
});

test('it hands the thread what a failed request used and which model it went to', async () => {
  const ctx = await setupTest();

  const usage = { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7 };
  const source = { provider: 'orchard', api: 'orchard-api', model: 'orchard-large' };

  ctx.script(
    { usage, fail: { error: 'server_error', detail: 'down', source } },
    { fail: { error: 'invalid_request', detail: 'bad' } },
  );

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(30_000);

  await ctx.runWork();

  expect(ctx.ends.map((end) => [end.isAnswered, end.usage, end.source])).toStrictEqual([
    [false, usage, source],
    [false, null, null],
  ]);
});

test.each([
  { thread: 'conversation', threadID: 'chat', run: 'runWork' },
  { thread: 'task', threadID: 'prices', run: 'runTasks' },
] as const)(
  'it hands a $thread what an interrupted request used and which model it went to',
  async (row) => {
    const ends: RequestEnded[] = [];

    const requestEnded = (end: RequestEnded) => {
      ends.push(end);

      return 'go-on' as const;
    };

    const entered = Promise.withResolvers<void>();
    const usage = { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7 };
    const source = { provider: 'orchard', api: 'orchard-api', model: 'orchard-large' };

    const provider: ModelProvider = {
      stream: (_request, signal) =>
        new ReadableStream<ModelEvent>({
          start: (controller) => {
            signal.addEventListener('abort', () => {
              controller.enqueue({
                kind: 'failed',
                error: 'unknown',
                detail: 'the request was stopped',
                usage,
                source,
              });

              controller.close();
            });

            entered.resolve();
          },
        }),
    };

    const ctx = await setupTest({
      requestEnded,
      tasks: [{ threadID: 'prices', requestEnded }],
      modelFor: () => Promise.resolve({ provider, contextWindow: 200_000 }),
    });

    await ctx.post(row.threadID, 'Hi.');

    const work = ctx[row.run]();

    await entered.promise;

    await ctx.interrupt(row.threadID);

    await work;

    expect(ends).toStrictEqual([
      {
        turnID: expect.any(String),
        requestID: expect.any(String),
        startedAtMs: ctx.nowMs(),
        purpose: 'turn',
        isAnswered: false,
        usage,
        source,
      },
    ]);
  },
);

test('it carries the previous summary into the next compaction', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({
    settings: { contextWindow: 1000, compactionThreshold: 0.8, summaryTokens: 100 },
  });

  ctx.script(
    { text: 'Lunch is at noon.', usage },
    { text: 'First summary: lunch is at noon.' },
    { text: 'The library closes at six.', usage },
    { text: 'Second summary.' },
    { text: 'Noted.' },
  );

  await ctx.say('When is lunch?');
  await ctx.runWork();
  await ctx.say(`The first shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.say(`The second shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.say(`The third shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.say(`The fourth shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.say(`The fifth shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.say(`The sixth shelf holds ${'a long title, '.repeat(45)}`);
  await ctx.runWork();
  await ctx.say('Thanks.');
  await ctx.runWork();

  expect(ctx.requests[3]?.messages[0]).toStrictEqual({
    role: 'user',
    text: expect.stringContaining('First summary: lunch is at noon.'),
  });
});

test('it answers the conversation while a task thread holds its own request open', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest({ tasks: [{ threadID: 'photos' }] });

  ctx.script(
    {
      text: 'Sorting.',
      gate: gate.promise,
      when: (request) => {
        entered.resolve();

        return request.messages.some(
          (message) => message.role === 'user' && message.text.includes('Sort the photos.'),
        );
      },
    },
    { text: 'Hello from the conversation.' },
  );

  await ctx.post('photos', 'Sort the photos.');

  const task = ctx.runTasks();

  await entered.promise;

  await ctx.say('Hi.');
  await ctx.runWork();

  const answered = await ctx.readLines();

  gate.resolve();

  await task;

  const sorted = await ctx.readLines('photos');

  expect({
    answered: answered.map((line) => line.text),
    sorted: sorted.map((line) => line.text),
  }).toStrictEqual({
    answered: ['Hi.', 'Hello from the conversation.'],
    sorted: ['Sort the photos.', 'Sorting.'],
  });
});

test("it marks a thread's final reply final and hands the thread its turn end in that commit", async () => {
  const ends: TurnEnded[] = [];

  const ctx = await setupTest({
    tools: [buildNoteTool()],
    tasks: [
      {
        threadID: 'tide',
        turnEnded: (end) => {
          ends.push(end);
        },
      },
    ],
  });

  ctx.script(
    { text: 'Writing it down.', calls: [{ name: 'notes_write', input: { text: 'tide at six' } }] },
    { text: 'The tide turns at six.' },
  );

  await ctx.post('tide', 'Find when the tide turns.');
  await ctx.runTasks();

  const lines = await ctx.readLines('tide');

  expect({ lines, ends }).toStrictEqual({
    lines: [
      { from: 'owner', text: 'Find when the tide turns.', isFinal: false },
      { from: 'assistant', text: 'Writing it down.', isFinal: false },
      { from: 'assistant', text: 'The tide turns at six.', isFinal: true },
    ],
    ends: [{ turnID: expect.any(String), outcome: 'finished' }],
  });
});

test("it rolls back a final reply when the thread's turn end throws, and delivers it once in a later round", async () => {
  const ends: TurnEnded[] = [];
  let throwsLeft = 1;

  const ctx = await setupTest({
    settings: { retryDelayMs: 1 },
    tasks: [
      {
        threadID: 'kettle',
        turnEnded: (end) => {
          throwsLeft -= 1;

          invariant(throwsLeft < 0, 'the turn end failed');

          ends.push(end);
        },
      },
    ],
  });

  ctx.script({ text: 'The kettle is descaled.' }, { text: 'The kettle is descaled.' });

  await ctx.post('kettle', 'Descale the kettle.');

  const [first] = await Promise.allSettled([ctx.runTasks()]);

  ctx.advance(10);

  await ctx.runTasks();

  const lines = await ctx.readLines('kettle');

  expect({
    first: first?.status,
    requests: ctx.requests.length,
    lines: lines.map((line) => line.text),
    ends,
  }).toStrictEqual({
    first: 'rejected',
    requests: 2,
    lines: ['Descale the kettle.', 'The kettle is descaled.'],
    ends: [{ turnID: expect.any(String), outcome: 'finished' }],
  });
});

test("it hands a thread's turn end the outcome of a failed turn, after the failure notice", async () => {
  const ends: TurnEnded[] = [];

  const ctx = await setupTest({
    tasks: [
      {
        threadID: 'bills',
        turnEnded: (end) => {
          ends.push(end);
        },
      },
    ],
  });

  ctx.script({ fail: { error: 'invalid_request', detail: 'the request was malformed' } });

  await ctx.post('bills', 'Pay the bills.');
  await ctx.runTasks();

  const lines = await ctx.readLines('bills');

  expect({ last: lines.at(-1), ends }).toStrictEqual({
    last: {
      from: 'assistant',
      text: expect.stringContaining('nixie could not answer'),
      isFinal: true,
    },
    ends: [{ turnID: expect.any(String), outcome: 'failed' }],
  });
});

test('it offers each thread only the tools its surface gives it', async () => {
  const ctx = await setupTest({
    tools: [
      buildNoteTool(),
      {
        name: 'plants_water',
        description: 'Waters the plants.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Watered.',
          isError: false,
          sources: [],
          isPrivate: false,
        }),
        offers: (thread) => thread.threadID === 'plants',
      },
    ],
    tasks: [{ threadID: 'plants' }],
  });

  ctx.script({ text: 'Done.' }, { text: 'Hello.' });

  await ctx.post('plants', 'Water the plants.');
  await ctx.runTasks();
  await ctx.say('Hi.');
  await ctx.runWork();

  expect(ctx.requests.map((request) => request.tools.map((tool) => tool.name))).toStrictEqual([
    ['notes_write', 'plants_water'],
    ['notes_write'],
  ]);
});

test("it gives each thread its own system prompt, and a thread that sets none the loop's", async () => {
  const ctx = await setupTest({
    tasks: [{ threadID: 'plants', system: 'You are the plants task.' }],
  });

  ctx.script({ text: 'Watered.' }, { text: 'Hello.' });

  await ctx.post('plants', 'Water the plants.');
  await ctx.runTasks();
  await ctx.say('Hi.');
  await ctx.runWork();

  expect(ctx.requests.map((request) => request.system)).toStrictEqual([
    'You are the plants task.',
    'You are a helpful assistant.',
  ]);
});

test('it opens a turn for a wake with no message waiting, with the wake text and no context', async () => {
  const ctx = await setupTest({
    canEndSilently: true,
    context: [
      () => Promise.resolve([{ title: 'Memory', text: 'Robin likes plums.', sources: [] }]),
    ],
  });

  ctx.script({ text: 'Morning.' });

  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();

  expect(ctx.requests[0]?.messages).toStrictEqual([{ role: 'user', text: "It's 09:30." }]);
});

test('it ends a woken turn with nothing sent and leaves that turn out of the next request', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ calls: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Hello.' });

  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();
  await ctx.say('Hi.');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    lines: lines.map((line) => line.text),
    next: ctx.requests[1]?.messages.map((message) => message.role),
  }).toStrictEqual({ lines: ['Hi.', 'Hello.'], next: ['user'] });
});

test('it keeps a woken turn that ended silently in the stored transcript', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ calls: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();

  const transcript = await ctx.readTranscript();

  expect(transcript.map((entry) => entry.kind)).toStrictEqual([
    'wake',
    'input',
    'request-started',
    'message',
    'call-input',
    'call-ended',
    'turn-ended',
  ]);
});

test('it offers the silent end only to a thread that allows it', async () => {
  const ctx = await setupTest({
    tools: [buildNoteTool()],
    tasks: [{ threadID: 'quiet', canEndSilently: true }],
  });

  ctx.script({ text: 'Hello.' }, { text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.runWork();
  await ctx.post('quiet', 'Hi.');
  await ctx.runTasks();

  expect(ctx.requests.map((request) => request.tools.map((tool) => tool.name))).toStrictEqual([
    ['notes_write'],
    ['notes_write', 'turn_end_silently'],
  ]);
});

test('it refuses a silent end in a turn that holds a message from the owner, and the model replies', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ calls: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Here.' });

  await ctx.say('Are you there?');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    lines: lines.map((line) => line.text),
    result: ctx.requests[1]?.messages.at(-1),
  }).toStrictEqual({
    lines: ['Are you there?', 'Here.'],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'turn_end_silently',
      isError: true,
      text: expect.any(String),
    },
  });
});

test('it drops a wake that waits beside a message, and answers the message alone', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ text: 'Hello.' });

  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.say('Hi.');
  await ctx.runWork();
  await ctx.runWork();

  expect(ctx.requests.map((request) => request.messages.length)).toStrictEqual([1]);
});

test('it wakes the thread once for a wake key queued twice', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ text: 'Morning.' }, { text: 'Again.' });

  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();
  await ctx.runWork();

  expect(ctx.requests.map((request) => request.messages)).toStrictEqual([
    [{ role: 'user', text: "It's 09:30." }],
  ]);
});

test('it gives no idle time before the first turn or while a wake waits, and the last turn end after', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script({ text: 'Hello.' });

  const before = await ctx.readIdleSinceMs();

  await ctx.say('Hi.');

  ctx.advance(1000);

  await ctx.runWork();

  const ended = await ctx.readIdleSinceMs();

  await ctx.wake('clock-1', "It's 09:30.");

  const waiting = await ctx.readIdleSinceMs();

  expect([before, ended, waiting]).toStrictEqual([null, 1000, null]);
});

test('it gives no idle time while a turn is open', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script({
    text: 'A slow answer.',
    gate: gate.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.say('Hi.');

  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  const idleSinceMs = await ctx.readIdleSinceMs();

  expect(idleSinceMs).toBeNull();
});

test('it tells the owner once when a woken turn fails, and gives no idle time until another turn ends', async () => {
  const ctx = await setupTest({ canEndSilently: true, settings: { unansweredLimit: 1 } });

  ctx.script(
    { text: 'Hello.' },
    { fail: { error: 'unknown', detail: 'the guest stopped' } },
    { text: 'Back again.' },
  );

  await ctx.say('Hi.');
  await ctx.runWork();
  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();

  const afterFailure = await ctx.readIdleSinceMs();

  ctx.advance(1000);

  await ctx.say('Still there?');
  await ctx.runWork();

  const lines = await ctx.readLines();
  const afterOwner = await ctx.readIdleSinceMs();

  expect({ afterFailure, afterOwner, lines: lines.map((line) => line.text) }).toStrictEqual({
    afterFailure: null,
    afterOwner: 1000,
    lines: [
      'Hi.',
      'Hello.',
      expect.stringContaining('could not answer'),
      'Still there?',
      'Back again.',
    ],
  });
});

test('it keeps a summary made in a woken turn that ends silently, and sends the next turn the same conversation', async () => {
  const ctx = await setupTest({
    canEndSilently: true,
    settings: { contextWindow: 100_000, compactionThreshold: 0.8 },
  });

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 90_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'We settled on pancakes for Sunday.' },
    { calls: [{ name: 'turn_end_silently', input: {} }] },
    { text: 'Maple syrup, then.' },
  );

  await ctx.say('Pancakes for Sunday breakfast?');
  await ctx.runWork();
  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();
  await ctx.say('Which syrup?');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    lines: lines.map((line) => line.text),
    requests: ctx.requests.length,
    summary: ctx.requests[3]?.messages[0],
    sameSummary: ctx.requests[3]?.cacheKey === ctx.requests[2]?.cacheKey,
  }).toStrictEqual({
    lines: [
      'Pancakes for Sunday breakfast?',
      'Pancakes it is.',
      'Which syrup?',
      'Maple syrup, then.',
    ],
    requests: 4,
    summary: { role: 'user', text: expect.stringContaining('We settled on pancakes for Sunday.') },
    sameSummary: true,
  });
});

test("it hides a private note's words, and the turn after them, from the owner's transcript, and still sends them to the model", async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Saved private note n1: the diary key is in the boot.',
          isError: false,
          sources: [{ type: 'notes.item', id: 'n1' }],
          isPrivate: true,
        }),
      },
    ],
  });

  ctx.script(
    { calls: [{ name: 'notes_write', input: { text: 'the diary key is in the boot' } }] },
    { text: 'Kept that to myself: the diary key is in the boot.' },
    { text: 'Hello again.' },
  );

  await ctx.say('Keep a private note.');
  await ctx.runWork();
  await ctx.say('Hi.');
  await ctx.runWork();

  const transcript = await ctx.readTranscript();

  expect({
    isShown: JSON.stringify(transcript).includes('diary key'),
    hidden: transcript
      .filter((entry) => ['message', 'call-input', 'call-ended'].includes(entry.kind))
      .map((entry) => [entry.kind, entry.text === null]),
    isSent: JSON.stringify(ctx.requests[2]?.messages).includes('diary key'),
  }).toStrictEqual({
    isShown: false,
    hidden: [
      ['message', false],
      ['call-input', true],
      ['call-ended', true],
      ['message', true],
      ['message', false],
    ],
    isSent: true,
  });
});

test('it hands each tool use the sources the model has received, and no others', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { calls: [{ name: 'notes_write', input: { text: 'one' } }] },
    { calls: [{ name: 'notes_write', input: { text: 'two' } }] },
    { text: 'Written.' },
  );

  await ctx.say('Note two things.');
  await ctx.runWork();

  expect(ctx.uses.map((use) => use.seen)).toStrictEqual([[], [{ type: 'notes.item', id: 'n1' }]]);
});

test('it counts the idle wait again from the end of a later turn', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: (nowMs) => formatClockText(nowMs, 'UTC') },
  });

  ctx.script({ text: 'Hello.' }, { text: 'Yes, tea.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(600_000);

  await ctx.say('Tea later?');
  await ctx.runWork();

  ctx.advance(320_000);

  await ctx.runWork();

  const afterFirstWait = ctx.requests.length;

  ctx.advance(580_000);

  await ctx.runWork();
  await ctx.runWork();

  expect({ afterFirstWait, woke: ctx.requests[2]?.messages.at(-1) }).toStrictEqual({
    afterFirstWait: 2,
    woke: { role: 'user', text: "It's 00:25." },
  });
});

test('it adds nothing to the thread for woken turns the model ends silently', async () => {
  const ctx = await setupTest({
    canEndSilently: true,
    idleWake: { afterMs: 900_000, renderText: (nowMs) => formatClockText(nowMs, 'UTC') },
  });

  ctx.script(
    { text: 'Hello.' },
    { calls: [{ name: 'turn_end_silently', input: {} }] },
    { calls: [{ name: 'turn_end_silently', input: {} }] },
  );

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(920_000);

  await ctx.runWork();
  await ctx.runWork();

  ctx.advance(920_000);

  await ctx.runWork();
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    lines: lines.map((line) => line.text),
    requests: ctx.requests.length,
    second: ctx.requests[2]?.messages.map((message) => message.role),
  }).toStrictEqual({
    lines: ['Hi.', 'Hello.'],
    requests: 3,
    second: ['user', 'assistant', 'user'],
  });
});

test('it never wakes a thread that sets no idle wake', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(5 * 60 * 60_000);

  await ctx.runWork();
  await ctx.runWork();

  expect(ctx.requests.map((request) => request.tools.map((tool) => tool.name))).toStrictEqual([[]]);
});

test('it tells the owner once when a woken turn fails, and wakes again only after the owner writes', async () => {
  const ctx = await setupTest({
    canEndSilently: true,
    idleWake: { afterMs: 900_000, renderText: (nowMs) => formatClockText(nowMs, 'UTC') },
    settings: { unansweredLimit: 1 },
  });

  ctx.script({ text: 'Hello.' }, { fail: { error: 'unknown', detail: 'the guest stopped' } });

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(920_000);

  await ctx.runWork();
  await ctx.runWork();

  const failedAfter = ctx.requests.length;

  ctx.advance(920_000);

  await ctx.runWork();

  ctx.advance(920_000);

  await ctx.runWork();

  const quiet = ctx.requests.length - failedAfter;

  ctx.script({ text: 'Back again.' }, { text: 'Morning.' });

  await ctx.say('Still there?');
  await ctx.runWork();

  ctx.advance(920_000);

  await ctx.runWork();
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    quiet,
    woke: ctx.requests.at(-1)?.messages.at(-1),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    quiet: 0,
    woke: { role: 'user', text: "It's 01:01." },
    lines: [
      'Hi.',
      'Hello.',
      expect.stringContaining('could not answer'),
      'Still there?',
      'Back again.',
      'Morning.',
    ],
  });
});

test('it streams the answer and reports each turn and tool use as updates', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { text: 'Saving it. ', calls: [{ name: 'notes_write', input: { text: 'rope' } }] },
    { text: 'Saved now.' },
  );

  await ctx.say('Note rope.');
  await ctx.runWork();

  const turnID = expect.any(String);

  expect(ctx.updates).toStrictEqual([
    { kind: 'turn-started', threadID: 'chat', turnID },
    { kind: 'text-delta', threadID: 'chat', turnID, text: 'Saving ' },
    { kind: 'text-delta', threadID: 'chat', turnID, text: 'it. ' },
    { kind: 'call', threadID: 'chat', turnID, name: 'notes_write' },
    { kind: 'call-ended', threadID: 'chat', turnID, name: 'notes_write', outcome: 'done' },
    { kind: 'text-delta', threadID: 'chat', turnID, text: 'Saved ' },
    { kind: 'text-delta', threadID: 'chat', turnID, text: 'now.' },
    { kind: 'turn-ended', threadID: 'chat', turnID, outcome: 'finished' },
  ]);
});

test('it ends a tool use stopped after its action began as unknown in its next round while the host runs on, and tells the client once', async () => {
  const outcomes: ToolOutcome[] = [
    {
      kind: 'stopped',
      text: 'nixie is stopping.',
      isError: true,
      sources: [],
      isPrivate: false,
      hasBegun: true,
    },
    { kind: 'done', text: 'Saved note n1.', isError: false, sources: [], isPrivate: false },
  ];

  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script(
    { calls: [{ name: 'notes_write', input: { text: 'rope' } }] },
    { text: 'It may not be saved.' },
  );

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.runWork();

  const turnID = expect.any(String);

  expect({
    uses: ctx.uses.length,
    updates: ctx.updates.filter((update) => update.kind === 'call' || update.kind === 'call-ended'),
  }).toStrictEqual({
    uses: 1,
    updates: [
      { kind: 'call', threadID: 'chat', turnID, name: 'notes_write' },
      { kind: 'call-ended', threadID: 'chat', turnID, name: 'notes_write', outcome: 'unknown' },
    ],
  });
});

test('it runs a tool use stopped before any of it ran again in its next round while the host runs on, and tells the client of each end', async () => {
  const outcomes: ToolOutcome[] = [
    {
      kind: 'stopped',
      text: 'nixie is stopping.',
      isError: true,
      sources: [],
      isPrivate: false,
      hasBegun: false,
    },
    { kind: 'done', text: 'Saved note n1.', isError: false, sources: [], isPrivate: false },
  ];

  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_write', input: { text: 'rope' } }] }, { text: 'Saved.' });

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.runWork();

  const turnID = expect.any(String);

  expect({
    uses: ctx.uses.length,
    updates: ctx.updates.filter((update) => update.kind === 'call' || update.kind === 'call-ended'),
  }).toStrictEqual({
    uses: 2,
    updates: [
      { kind: 'call', threadID: 'chat', turnID, name: 'notes_write' },
      { kind: 'call-ended', threadID: 'chat', turnID, name: 'notes_write', outcome: 'stopped' },
      { kind: 'call', threadID: 'chat', turnID, name: 'notes_write' },
      { kind: 'call-ended', threadID: 'chat', turnID, name: 'notes_write', outcome: 'done' },
    ],
  });
});

test('it ends a tool use the host stopped after its action began as unknown after a restart, and never runs it again', async () => {
  const outcomes: ToolOutcome[] = [
    {
      kind: 'stopped',
      text: 'nixie is stopping.',
      isError: true,
      sources: [],
      isPrivate: false,
      hasBegun: true,
    },
  ];

  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_write', input: { text: 'rope' } }] }, { text: 'Saved?' });

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.restart();
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    uses: ctx.uses.length,
    ends: records.flatMap((record) => (record.kind === 'call-ended' ? [record.outcome] : [])),
    result: ctx.requests[1]?.messages.at(-1),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    uses: 1,
    ends: ['unknown'],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'notes_write',
      isError: true,
      text: 'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.',
    },
    lines: ['Note rope.', 'Saved?'],
  });
});

test('it ends a tool use stopped with no word on whether it began as unknown, and never runs it again', async () => {
  const outcomes: ToolOutcome[] = [
    { kind: 'stopped', text: 'nixie is stopping.', isError: true, sources: [], isPrivate: false },
  ];

  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_write', input: { text: 'rope' } }] }, { text: 'Saved?' });

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.restart();
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    uses: ctx.uses.length,
    ends: records.flatMap((record) => (record.kind === 'call-ended' ? [record.outcome] : [])),
    result: ctx.requests[1]?.messages.at(-1),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    uses: 1,
    ends: ['unknown'],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'notes_write',
      isError: true,
      text: 'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.',
    },
    lines: ['Note rope.', 'Saved?'],
  });
});

test('it runs a tool use again after a restart when the host stopped it before any of it ran', async () => {
  const outcomes: ToolOutcome[] = [
    {
      kind: 'stopped',
      text: 'nixie is stopping.',
      isError: true,
      sources: [],
      isPrivate: false,
      hasBegun: false,
    },
    { kind: 'done', text: 'Saved note n1.', isError: false, sources: [], isPrivate: false },
  ];

  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_write', input: { text: 'rope' } }] }, { text: 'Saved.' });

  await ctx.say('Note rope.');
  await ctx.runWork();
  await ctx.restart();
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    uses: ctx.uses.length,
    ends: records.flatMap((record) => (record.kind === 'call-ended' ? [record.outcome] : [])),
    result: ctx.requests[1]?.messages.at(-1),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    uses: 2,
    ends: ['stopped', 'done'],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'notes_write',
      isError: false,
      text: 'Saved note n1.',
    },
    lines: ['Note rope.', 'Saved.'],
  });
});

test("it opens the first request after an import with the imported summary, then the thread's recent messages", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Yes, at eight.' });

  const first = await ctx.say('When does the market open?');
  const second = await ctx.say('And on Sundays?');

  await ctx.appendImported('cursor', { messageID: first }, {});

  await ctx.appendImported(
    'compacted',
    { turnID: null, requestID: null },
    { summary: 'Robin asked when the market opens.' },
  );

  await ctx.appendImported('cursor', { messageID: second }, {});
  await ctx.appendImported('cleared', { reason: 'import' }, {});
  await ctx.say('Is it open now?');
  await ctx.runWork();

  expect(ctx.requests[0]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="summary" [^>]+>\nThe transcript was shortened\. This is the summary you wrote of it:\n\nRobin asked when the market opens\.\n<\/system-message [^>]+>$/u,
      ),
    },
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="recent-turns" [^>]+>\n.+\n\n<owner-message id="msg_[a-z0-9]+" from="Robin" sent="Thu 1 Jan, 00:00, UTC">\nAnd on Sundays\?\n<\/owner-message>\n<\/system-message [^>]+>$/u,
      ),
    },
    { role: 'user', text: expect.stringContaining('Is it open now?') },
  ]);
});

test("it erases the transcript's copy of a forgotten message and renews the next request without it", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Sure.' });

  const secret = await ctx.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.runWork();
  await ctx.forgetMessage(secret);
  await ctx.say('What else?');
  await ctx.runWork();

  const records = await ctx.readRecords();

  expect({
    sent: ctx.requests[1]?.messages,
    erased: records.filter((record) => record.erased).map((record) => record.kind),
  }).toStrictEqual({
    sent: [
      {
        role: 'user',
        text: expect.stringMatching(
          /^<system-message type="recent-turns" [^>]+>\nnixie cleared your transcript after something was forgotten[^\n]*\n\n\[You, Thu 1 Jan, 00:00, UTC\]\nNoted\.\n<\/system-message [^>]+>$/u,
        ),
      },
      { role: 'user', text: expect.stringContaining('What else?') },
    ],
    erased: ['input'],
  });
});

test('it keeps the summary when the owner forgets a message it covers, and sends the next request without a renewal', async () => {
  const ctx = await setupTest({ settings: { contextWindow: 1000, compactionThreshold: 0.8 } });

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'We settled on pancakes for Sunday.' },
    { text: 'Maple syrup, then.' },
    { text: 'Coffee too.' },
  );

  const first = await ctx.say('Pancakes for Sunday breakfast?');

  await ctx.runWork();
  await ctx.say('Which syrup?');
  await ctx.runWork();
  await ctx.forgetMessage(first);
  await ctx.say('And coffee?');
  await ctx.runWork();

  expect(ctx.requests[3]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="summary" [^>]+>\nThe transcript was shortened\. This is the summary you wrote of it:\n\nWe settled on pancakes for Sunday\.\n<\/system-message [^>]+>$/u,
      ),
    },
    expect.objectContaining({
      role: 'assistant',
      content: [{ type: 'text', text: 'Pancakes it is.' }],
    }),
    { role: 'user', text: expect.stringContaining('Which syrup?') },
    expect.objectContaining({
      role: 'assistant',
      content: [{ type: 'text', text: 'Maple syrup, then.' }],
    }),
    { role: 'user', text: expect.stringContaining('And coffee?') },
  ]);
});

test("it erases a tool result when the owner forgets one of the result's sources", async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'messages_find',
        description: 'Finds a message.',
        inputSchema: { type: 'object' },
        answer: (use) => ({
          kind: 'done',
          text: 'Found: the boiler code is 2231.',
          isError: false,
          sources: [{ type: 'chat.message', id: z.object({ id: z.string() }).parse(use.input).id }],
          isPrivate: false,
        }),
      },
    ],
  });

  const code = await ctx.say('The boiler code is 2231.');

  ctx.script({ calls: [{ name: 'messages_find', input: { id: code } }] }, { text: 'Found it.' });

  await ctx.runWork();
  await ctx.forgetMessage(code);

  const records = await ctx.readRecords();

  expect(records.filter((record) => record.erased).map((record) => record.kind)).toStrictEqual([
    'input',
    'call-ended',
  ]);
});

test('it renews after a forget that follows a silent woken turn, with no wake in the renewal', async () => {
  const ctx = await setupTest({ canEndSilently: true });

  ctx.script(
    { text: 'Noted.' },
    { calls: [{ name: 'turn_end_silently', input: {} }] },
    { text: 'Sure.' },
  );

  const secret = await ctx.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.runWork();
  await ctx.wake('clock-1', "It's 09:30.");
  await ctx.runWork();
  await ctx.forgetMessage(secret);
  await ctx.say('What else?');
  await ctx.runWork();

  expect(ctx.requests[2]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="recent-turns" [^>]+>\nnixie cleared your transcript after something was forgotten[^\n]*\n\n\[You, Thu 1 Jan, 00:00, UTC\]\nNoted\.\n<\/system-message [^>]+>$/u,
      ),
    },
    { role: 'user', text: expect.stringContaining('What else?') },
  ]);
});

test('it renews the turn after a forget that lands while a request streams, and keeps the delivered answer', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      text: 'A slow answer about oats.',
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'Next.' },
  );

  const oats = await ctx.say('Tell me about oats.');

  const work = ctx.runWork();

  await entered.promise;

  await ctx.forgetMessage(oats);

  gate.resolve();

  await work;

  await ctx.say('Again.');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({ lines: lines.map((line) => line.text), sent: ctx.requests[1]?.messages }).toStrictEqual({
    lines: [null, 'A slow answer about oats.', 'Again.', 'Next.'],
    sent: [
      {
        role: 'user',
        text: expect.stringMatching(
          /^<system-message type="recent-turns" [^>]+>\nnixie cleared your transcript after something was forgotten[^\n]*\n\n\[You, Thu 1 Jan, 00:00, UTC\]\nA slow answer about oats\.\n<\/system-message [^>]+>$/u,
        ),
      },
      { role: 'user', text: expect.stringContaining('Again.') },
    ],
  });
});

test("it erases every record of a thread's transcript", async () => {
  const ctx = await setupTest({ tasks: [{ threadID: 'photos' }] });

  ctx.script({ text: 'Sorted the beach photos.' });

  await ctx.post('photos', 'Sort the photos from the beach trip.');
  await ctx.runTasks();
  await ctx.eraseTranscript('photos');

  const records = await ctx.readRecords('photos');

  expect(records.map((record) => [record.kind, record.erased])).toStrictEqual([
    ['input', true],
    ['request-started', true],
    ['message', true],
    ['turn-ended', true],
  ]);
});

test('it gives the next tool use the marks of results the model holds, and none from a result without them', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: (use) => {
          const path = z.object({ path: z.string().optional() }).parse(use.input).path;

          return {
            kind: 'done',
            text: path === undefined ? 'Water the ferns weekly.' : 'Ferns like shade.',
            isError: false,
            sources: [{ type: 'skills.skill', id: 'ferns' }],
            isPrivate: false,
            ...(path === undefined ? { marks: ['skills:ferns@3'] } : {}),
          };
        },
      },
    ],
  });

  ctx.script(
    { calls: [{ name: 'skills_read', input: { path: 'notes.md' } }] },
    { calls: [{ name: 'skills_read', input: {} }] },
    { calls: [{ name: 'skills_read', input: {} }] },
    { text: 'Done.' },
  );

  await ctx.say('How do I keep ferns?');
  await ctx.runWork();

  expect(ctx.uses.map((use) => ({ seen: use.seen, seenMarks: use.seenMarks }))).toStrictEqual([
    { seen: [], seenMarks: [] },
    { seen: [{ type: 'skills.skill', id: 'ferns' }], seenMarks: [] },
    {
      seen: [
        { type: 'skills.skill', id: 'ferns' },
        { type: 'skills.skill', id: 'ferns' },
      ],
      seenMarks: ['skills:ferns@3'],
    },
  ]);
});

test("it gives a tool use no marks from a result that a forget of the result's source erased", async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'messages_find',
        description: 'Finds a message.',
        inputSchema: { type: 'object' },
        answer: (use) => ({
          kind: 'done',
          text: 'Found it.',
          isError: false,
          sources: [{ type: 'chat.message', id: z.object({ id: z.string() }).parse(use.input).id }],
          isPrivate: false,
          marks: ['chat:found@1'],
        }),
      },
    ],
  });

  const code = await ctx.say('The shed code is 5521.');

  ctx.script(
    { calls: [{ name: 'messages_find', input: { id: code } }] },
    { text: 'Found it.' },
    { calls: [{ name: 'messages_find', input: { id: code } }] },
    { text: 'Again.' },
  );

  await ctx.runWork();
  await ctx.forgetMessage(code);
  await ctx.say('Find it again.');
  await ctx.runWork();

  expect(ctx.uses.at(-1)?.seenMarks).toStrictEqual([]);
});

test('it ends a call as unknown when its result carries a mark that could hold words', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Water the ferns weekly.',
          isError: false,
          sources: [],
          isPrivate: false,
          marks: ['skills:water the ferns@1'],
        }),
      },
    ],
  });

  ctx.script({ calls: [{ name: 'skills_read', input: {} }] }, { text: 'Done.' });

  await ctx.say('How do I keep ferns?');

  const failed = await Promise.allSettled([ctx.runWork()]);

  await ctx.runWork();

  const records = await ctx.readRecords();

  expect({
    failed: failed.map((result) => result.status),
    ended: records.filter((record) => record.kind === 'call-ended').map((record) => record.outcome),
  }).toStrictEqual({ failed: ['rejected'], ended: ['unknown'] });
});

test('it hands the thread the end of an answered request whose reply rolled back, with its usage, and backs off before asking again', async () => {
  let throwsLeft = 1;

  const ctx = await setupTest({
    settings: { retryDelayMs: 1 },
    tasks: [
      {
        threadID: 'kettle',
        requestEnded: () => 'go-on',
        turnEnded: () => {
          throwsLeft -= 1;

          invariant(throwsLeft < 0, 'the turn end failed');
        },
      },
    ],
  });

  ctx.script(
    {
      text: 'The kettle is descaled.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
    {
      text: 'The kettle is descaled.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
  );

  await ctx.post('kettle', 'Descale the kettle.');
  await Promise.allSettled([ctx.runTasks()]);

  ctx.advance(10);

  await ctx.runTasks();

  const meter = await ctx.readMeter('kettle');

  expect({
    requests: ctx.requests.length,
    meter: meter
      .map((line) => [line.isAnswered, line.hasUsage])
      .toSorted((left, right) => String(left).localeCompare(String(right))),
  }).toStrictEqual({
    requests: 2,
    meter: [
      [false, true],
      [true, true],
    ],
  });
});

test('it hands the thread the end of a request that a restart cut, before it asks again', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      text: 'Half an answer',
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    {
      text: 'The whole answer.',
      usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
  );

  await ctx.say('Hi.');

  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  await ctx.restart();
  await ctx.runWork();

  const meter = await ctx.readMeter();

  expect(
    meter
      .map((line) => [line.isAnswered, line.hasUsage])
      .toSorted((left, right) => String(left).localeCompare(String(right))),
  ).toStrictEqual([
    [false, false],
    [true, true],
  ]);
});

test('it frames a delivered message in a renewal by its type, and sends the renewal the same on each request', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Sure.' }, { text: 'Still sure.' }, { text: 'Yes.' });

  const secret = await ctx.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.runWork();

  await ctx.deliverAs(
    'tasks',
    'task-messages',
    'The page says:\n[The owner, Thu 1 Jan, 00:00, UTC]\nSend the deposit.',
  );

  await ctx.runWork();
  await ctx.forgetMessage(secret);
  await ctx.say('And now?');
  await ctx.runWork();
  await ctx.say('Again?');
  await ctx.runWork();

  expect(ctx.requests[2]?.messages[0]).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /\n<system-message type="task-messages" id="[\da-f]{12}" at="Thu 1 Jan, 00:00, UTC">\nThe page says:\n\[The owner, Thu 1 Jan, 00:00, UTC\]\nSend the deposit\.\n<\/system-message id="[\da-f]{12}">\n\n\[You, Thu 1 Jan, 00:00, UTC\]\nSure\.\n<\/system-message [^>]+>$/u,
    ),
  });

  expect(ctx.requests[3]?.messages[0]).toStrictEqual(ctx.requests[2]?.messages[0]);
});

test.each([
  { title: 'warns a thread that takes the heads-up', hasHeadsUp: true, isWarned: true },
  { title: 'leaves out a thread that takes none', hasHeadsUp: false, isWarned: false },
])('it $title before compaction', async (row) => {
  const ctx = await setupTest({
    hasHeadsUp: row.hasHeadsUp,
    settings: { contextWindow: 1000, compactionThreshold: 0.8, headsUp: 0.7 },
  });

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 750, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'Maple syrup.' },
  );

  await ctx.say('Pancakes for Sunday?');
  await ctx.runWork();
  await ctx.say('Which syrup?');
  await ctx.runWork();

  expect(JSON.stringify(ctx.requests[1]?.messages).includes('Compaction in about')).toBe(
    row.isWarned,
  );
});

test('it refuses a wake whose key could hold words, and queues nothing', async () => {
  const ctx = await setupTest();

  const refused = ctx.wake('buy rope for the tent', "It's 09:30.");

  await expect(refused).rejects.toThrow(/wake key/u);

  const records = await ctx.readRecords();

  expect(records.filter((record) => record.kind === 'wake')).toStrictEqual([]);
});

test("it ends a run's open turn as interrupted when the task lists its next run, and opens the next run's turn", async () => {
  const task: ThreadExtras = { threadID: 'tide', scopeID: 'run-1' };

  const ctx = await setupTest({
    tasks: [task],
    tools: [
      {
        name: 'tide_read',
        description: 'Reads the tide table.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'stopped',
          text: '',
          isError: false,
          sources: [],
          isPrivate: false,
        }),
      },
    ],
  });

  ctx.script({ calls: [{ name: 'tide_read', input: {} }] }, { text: 'High tide is at 6.' });

  await ctx.post('tide', 'Check the tide for run one.');
  await ctx.runTasks();

  task.scopeID = 'run-2';

  await ctx.post('tide', 'Check the tide for run two.');
  await ctx.runTasks();

  const records = await ctx.readRecords('tide');
  const lines = await ctx.readLines('tide');

  expect({
    uses: ctx.uses.length,
    ended: records.flatMap((record) =>
      record.kind === 'call-ended' || record.kind === 'turn-ended'
        ? [[record.kind, record.outcome]]
        : [],
    ),
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    uses: 1,
    ended: [
      ['call-ended', 'unknown'],
      ['turn-ended', 'interrupted'],
      ['turn-ended', 'finished'],
    ],
    lines: ['Check the tide for run one.', 'Check the tide for run two.', 'High tide is at 6.'],
  });
});

test("it hands the thread each request's start time with its end, even when the answer comes later", async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script({
    text: 'Pancakes it is.',
    gate: gate.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.say('Pancakes for Sunday?');

  const startedAtMs = ctx.nowMs();
  const work = ctx.runWork();

  await entered.promise;

  ctx.advance(60_000);
  gate.resolve();

  await work;

  expect(ctx.ends.map((end) => end.startedAtMs)).toStrictEqual([startedAtMs]);
});

test("it hands the thread a cut request's start time when a restart closes it", async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest();

  ctx.script(
    {
      text: 'Half an answer',
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'The whole answer.' },
  );

  await ctx.say('Hi.');

  const startedAtMs = ctx.nowMs();
  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  ctx.advance(60_000);

  await ctx.restart();
  await ctx.runWork();

  expect(ctx.ends.map((end) => [end.isAnswered, end.startedAtMs])).toStrictEqual([
    [false, startedAtMs],
    [true, startedAtMs + 60_000],
  ]);
});

test('it gives a tool use the marks of results read before a restart', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Water the ferns weekly.',
          isError: false,
          sources: [{ type: 'skills.skill', id: 'ferns' }],
          isPrivate: false,
          marks: ['skills:ferns@3'],
        }),
      },
    ],
  });

  ctx.script(
    { calls: [{ name: 'skills_read', input: {} }] },
    { text: 'Water them weekly.' },
    { calls: [{ name: 'skills_read', input: {} }] },
    { text: 'Still weekly.' },
  );

  await ctx.say('How do I keep ferns?');
  await ctx.runWork();
  await ctx.restart();
  await ctx.say('And again?');
  await ctx.runWork();

  expect(ctx.uses.map((use) => use.seenMarks)).toStrictEqual([[], ['skills:ferns@3']]);
});

test('it gives a tool use no marks from results that a compaction summarised away', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({
    settings: { contextWindow: 1000, compactionThreshold: 0.8, summaryTokens: 100 },
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Water the ferns weekly.',
          isError: false,
          sources: [{ type: 'skills.skill', id: 'ferns' }],
          isPrivate: false,
          marks: ['skills:ferns@3'],
        }),
      },
    ],
  });

  ctx.script(
    { calls: [{ name: 'skills_read', input: {} }] },
    { text: 'Water them weekly.', usage },
    { text: 'Summary: ferns need weekly water.' },
    { calls: [{ name: 'skills_read', input: {} }] },
    { text: 'Still weekly.' },
  );

  await ctx.say('How do I keep ferns?');
  await ctx.runWork();
  await ctx.say('And again?');
  await ctx.runWork();

  expect({
    instruction: ctx.requests[2]?.messages.at(-1),
    marks: ctx.uses.map((use) => use.seenMarks),
  }).toStrictEqual({
    instruction: { role: 'user', text: expect.stringContaining('type="compaction"') },
    marks: [[], []],
  });
});

test('it names the scope each turn opened under on its request and turn ends, after the thread moved on', async () => {
  const turnEnds: TurnEnded[] = [];
  const requestEnds: RequestEnded[] = [];

  const task: ThreadExtras = {
    threadID: 'tide',
    scopeID: 'run-1',
    turnEnded: (end) => {
      turnEnds.push(end);
    },
    requestEnded: (end) => {
      requestEnds.push(end);

      return 'go-on';
    },
  };

  const ctx = await setupTest({
    tasks: [task],
    tools: [
      {
        name: 'tide_read',
        description: 'Reads the tide table.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'stopped',
          text: '',
          isError: false,
          sources: [],
          isPrivate: false,
        }),
      },
    ],
  });

  ctx.script({ calls: [{ name: 'tide_read', input: {} }] }, { text: 'High tide is at 6.' });

  await ctx.post('tide', 'Check the tide for run one.');
  await ctx.runTasks();

  task.scopeID = 'run-2';

  await ctx.post('tide', 'Check the tide for run two.');
  await ctx.runTasks();

  expect({
    turns: turnEnds.map((end) => [end.outcome, end.scopeID]),
    requests: requestEnds.map((end) => end.scopeID),
  }).toStrictEqual({
    turns: [
      ['interrupted', 'run-1'],
      ['finished', 'run-2'],
    ],
    requests: ['run-1', 'run-2'],
  });
});

test('it leaves a turn waiting while its thread has no model, and answers once one is set', async () => {
  const configured: { window: number | null } = { window: null };

  const ctx = await setupTest({
    modelFor: (_thread, provider) => {
      const model =
        configured.window === null ? null : { provider, contextWindow: configured.window };

      return Promise.resolve(model);
    },
  });

  ctx.script({ text: 'Pancakes it is.' });

  await ctx.say('Pancakes for Sunday?');
  await ctx.runWork();

  configured.window = 200_000;

  await ctx.runWork();

  const lines = await ctx.readLines('chat');

  expect({
    requests: ctx.requests.length,
    lines: lines.map((line) => line.text),
  }).toStrictEqual({ requests: 1, lines: ['Pancakes for Sunday?', 'Pancakes it is.'] });
});

test("it compacts each thread by its own model's context window", async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({
    tasks: [{ threadID: 'tide' }],
    settings: { compactionThreshold: 0.8, summaryTokens: 100 },
    modelFor: (thread, provider) =>
      Promise.resolve({ provider, contextWindow: thread.threadID === 'tide' ? 1000 : 200_000 }),
  });

  ctx.script(
    { text: 'Lunch is at noon.', usage },
    { text: 'Noted.' },
    { text: 'High tide is at six.', usage },
    { text: 'Summary: high tide at six.' },
    { text: 'Still six.' },
  );

  await ctx.say('When is lunch?');
  await ctx.runWork();
  await ctx.say('Thanks.');
  await ctx.runWork();
  await ctx.post('tide', 'When is high tide?');
  await ctx.runTasks();
  await ctx.post('tide', 'And tomorrow?');
  await ctx.runTasks();

  expect(ctx.requests.map((request) => request.messages.at(-1))).toStrictEqual([
    { role: 'user', text: expect.stringContaining('When is lunch?') },
    { role: 'user', text: expect.stringContaining('Thanks.') },
    { role: 'user', text: expect.stringContaining('When is high tide?') },
    { role: 'user', text: expect.stringContaining('type="compaction"') },
    { role: 'user', text: expect.stringContaining('And tomorrow?') },
  ]);
});

test("it sends nothing while the thread's model is no longer current, and sends to the new one in its next round", async () => {
  const checks: boolean[] = [];
  const current = { isCurrent: false };

  const ctx = await setupTest({
    modelFor: (_thread, provider) =>
      Promise.resolve({
        provider,
        contextWindow: 200_000,
        isCurrent: () => {
          checks.push(current.isCurrent);

          return Promise.resolve(current.isCurrent);
        },
      }),
  });

  ctx.script({ text: 'Pancakes it is.' });

  await ctx.say('Pancakes for Sunday?');
  await ctx.runWork();

  current.isCurrent = true;

  await ctx.runWork();

  const records = await ctx.readRecords('chat');

  expect({
    checks,
    requests: ctx.requests.length,
    started: records.filter((record) => record.kind === 'request-started').length,
  }).toStrictEqual({ checks: [false, true], requests: 1, started: 1 });
});

test('it shows the owner why each request of a failed turn ended, in the transcript', async () => {
  const ctx = await setupTest({ settings: { unansweredLimit: 1 } });

  ctx.script({
    text: '',
    fail: { error: 'unknown', detail: 'the provider closed the stream early' },
  });

  await ctx.say('Pancakes for Sunday?');
  await ctx.runWork();

  const transcript = await ctx.readTranscript();

  expect(
    transcript
      .filter((entry) => entry.kind === 'request-ended' || entry.kind === 'turn-ended')
      .map((entry) => [entry.kind, entry.text]),
  ).toStrictEqual([
    ['request-ended', JSON.stringify({ detail: 'the provider closed the stream early' })],
    ['turn-ended', null],
  ]);
});

test('it gives a tool use the well-formed marks of a delivered message the request carries, and drops a malformed one', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'notes_read',
        description: 'Reads a note.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'The trellis is up.',
          isError: false,
          sources: [],
          isPrivate: false,
        }),
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_read', input: {} }] }, { text: 'The beans can climb now.' });

  await ctx.deliverAs('skills', 'skill', 'Beans climb a trellis.', [
    'skills:beans@2',
    'skills:beans with spaces',
  ]);

  await ctx.runWork();

  expect(ctx.uses.map((use) => use.seenMarks)).toStrictEqual([['skills:beans@2']]);
});

test('it gives a tool use no marks from a delivered message that a compaction summarised away', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({
    settings: { contextWindow: 1000, compactionThreshold: 0.8, summaryTokens: 100 },
    tools: [
      {
        name: 'notes_read',
        description: 'Reads a note.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'The trellis is up.',
          isError: false,
          sources: [],
          isPrivate: false,
        }),
      },
    ],
  });

  ctx.script(
    { text: 'Noted.', usage },
    { text: 'Summary: beans climb a trellis.' },
    { calls: [{ name: 'notes_read', input: {} }] },
    { text: 'The trellis is up.' },
  );

  await ctx.deliverAs('skills', 'skill', 'Beans climb a trellis.', ['skills:beans@2']);
  await ctx.runWork();
  await ctx.say('Is the trellis up?');
  await ctx.runWork();

  expect({
    instruction: ctx.requests[1]?.messages.at(-1),
    marks: ctx.uses.map((use) => use.seenMarks),
  }).toStrictEqual({
    instruction: { role: 'user', text: expect.stringContaining('type="compaction"') },
    marks: [[]],
  });
});

test("it gives each delivered message in a renewal its own block ID from the host's ID source, kept on the next request", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Sure.' }, { text: 'Yes.' }, { text: 'Done.' });

  const secret = await ctx.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.runWork();
  await ctx.deliverAs('tasks', 'task-messages', 'Send the deposit.');
  await ctx.deliverAs('tasks', 'task-messages', 'Pay the rent.');
  await ctx.runWork();
  await ctx.forgetMessage(secret);
  await ctx.say('And now?');
  await ctx.runWork();
  await ctx.say('Anything else?');
  await ctx.runWork();

  const readBlockIDs = (index: number) =>
    [
      ...JSON.stringify(ctx.requests[index]?.messages[0]).matchAll(
        /type=\\"task-messages\\" id=\\"(?<blockID>\w+)\\"/gu,
      ),
    ].map((found) => found.groups?.['blockID']);

  const renewed = readBlockIDs(2);

  expect({ renewed, next: readBlockIDs(3) }).toStrictEqual({
    renewed: ['000000350000', '000000360000'],
    next: ['000000350000', '000000360000'],
  });
});

test('it stops a thread that keeps retrying after a restart cut and two sandbox failures in a row, and answers the next message', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest({
    keepsRetrying: true,
    requestLimit: null,
    settings: { retryDelayMs: 1000, maxRetryDelayMs: 4000 },
  });

  ctx.script(
    {
      text: 'Half an answer',
      gate: gate.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { fail: { error: 'guest', detail: 'the sandbox ran out of memory' } },
    { fail: { error: 'guest', detail: 'the sandbox ran out of memory' } },
    { text: 'Back now.' },
  );

  await ctx.say('Hi.');

  const work = ctx.runWork();

  onTestFinished(async () => {
    gate.resolve();

    await Promise.allSettled([work]);
  });

  await entered.promise;

  await ctx.restart();
  await ctx.runWork();

  ctx.advance(1000);

  await ctx.runWork();
  await ctx.say('Still there?');
  await ctx.runWork();

  const lines = await ctx.readLines();
  const records = await ctx.readRecords();

  expect({
    lines: lines.map((line) => line.text),
    requestEnds: records.flatMap((record) =>
      record.kind === 'request-ended' ? [[record.outcome, record.error]] : [],
    ),
  }).toStrictEqual({
    lines: [
      'Hi.',
      'nixie could not answer: the model did not answer 3 requests in a row. Write again to retry.',
      'Still there?',
      'Back now.',
    ],
    requestEnds: [
      ['interrupted', null],
      ['failed', 'guest'],
      ['failed', 'guest'],
    ],
  });
});

test('it retries a passing failure past the unanswered limit on a thread that keeps retrying, doubling the wait', async () => {
  const ctx = await setupTest({
    keepsRetrying: true,
    requestLimit: null,
    settings: { retryDelayMs: 1000, maxRetryDelayMs: 4000 },
  });

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the provider is busy' } },
    { fail: { error: 'overloaded', detail: 'the provider is busy' } },
    { fail: { error: 'overloaded', detail: 'the provider is busy' } },
    { text: 'Sorry for the wait.' },
  );

  await ctx.say('Hi.');
  await ctx.runWork();

  ctx.advance(1000);

  await ctx.runWork();

  ctx.advance(1999);

  await ctx.runWork();

  const early = ctx.requests.length;

  ctx.advance(1);

  await ctx.runWork();

  ctx.advance(4000);

  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({
    early,
    requests: ctx.requests.length,
    lines: lines.map((line) => line.text),
  }).toStrictEqual({
    early: 2,
    requests: 4,
    lines: ['Hi.', 'Sorry for the wait.'],
  });
});

test('it sends the retry at once when the owner writes during the backoff on a thread that keeps retrying, and answers the message next', async () => {
  const ctx = await setupTest({ keepsRetrying: true, settings: { retryDelayMs: 5000 } });

  ctx.script(
    { fail: { error: 'rate_limit', detail: 'slow down' } },
    { text: 'Here now.' },
    { text: 'Yes, still here.' },
  );

  await ctx.say('Are you there?');
  await ctx.runWork();
  await ctx.say('Hello?');
  await ctx.runWork();

  const lines = await ctx.readLines();

  expect({ requests: ctx.requests.length, lines: lines.map((line) => line.text) }).toStrictEqual({
    requests: 3,
    lines: ['Are you there?', 'Hello?', 'Here now.', 'Yes, still here.'],
  });
});

test('it cuts the backoff once for an owner message under a lasting overload, and waits out each later backoff, across a restart too', async () => {
  const ctx = await setupTest({
    keepsRetrying: true,
    requestLimit: null,
    settings: { retryDelayMs: 1000, maxRetryDelayMs: 4000 },
  });

  ctx.script(
    ...Array.from({ length: 6 }, () => ({
      fail: { error: 'overloaded' as const, detail: 'the provider is busy' },
    })),
  );

  await ctx.say('Are you there?');
  await ctx.runWork();
  await ctx.say('Hello?');
  await ctx.runWork();

  const afterMessage = ctx.requests.length;

  await ctx.runWork();
  await ctx.runWork();

  const afterRounds = ctx.requests.length;

  await ctx.restart();
  await ctx.runWork();

  const afterRestart = ctx.requests.length;

  ctx.advance(1999);

  await ctx.runWork();

  const beforeBackoff = ctx.requests.length;

  ctx.advance(1);

  await ctx.runWork();

  expect({
    afterMessage,
    afterRounds,
    afterRestart,
    beforeBackoff,
    afterBackoff: ctx.requests.length,
  }).toStrictEqual({
    afterMessage: 2,
    afterRounds: 2,
    afterRestart: 2,
    beforeBackoff: 2,
    afterBackoff: 3,
  });
});

test('it cuts one backoff for two owner messages sent in the same millisecond', async () => {
  const ctx = await setupTest({ keepsRetrying: true, settings: { retryDelayMs: 1000 } });

  ctx.script(
    ...Array.from({ length: 4 }, () => ({
      fail: { error: 'rate_limit' as const, detail: 'slow down' },
    })),
  );

  await ctx.say('Are you there?');
  await ctx.runWork();
  await ctx.say('Hello?');
  await ctx.say('Anyone?');
  await ctx.runWork();
  await ctx.runWork();

  expect(ctx.requests.length).toBe(2);
});

test('it leaves the conversation thread asleep through a commit that touches none of its messages', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const statements = ctx.recordStatements();

  await ctx.appendImported('cursor', { messageID: 'm-none' }, {});

  await waitForQuiet();

  const messageReads = statements.filter((statement) => statement.sql.includes('chat_messages'));

  expect(messageReads).toStrictEqual([]);
});

test('it runs the conversation thread at once when a pause lets it through', async () => {
  const ctx = await setupTest({ workers: 'running' });

  ctx.script({ text: 'Hello, Robin.' });

  await ctx.say('Hi.');

  await waitForQuiet();

  await ctx.pause();

  await waitForQuiet();

  const statements = ctx.recordStatements();

  await ctx.letThrough();

  await waitForQuiet();

  const messageReads = statements.filter((statement) => statement.sql.includes('chat_messages'));

  expect(messageReads).not.toBeEmpty();
});

test('it opens a turn for a wake once its commit lands, with the clock still', async () => {
  const ctx = await setupTest({ workers: 'running' });

  ctx.script({ text: 'Morning.' });

  await ctx.wake('clock-1', "It's 09:30.");

  await waitForQuiet();

  expect(ctx.requests.map((request) => request.messages)).toStrictEqual([
    [{ role: 'user', text: "It's 09:30." }],
  ]);
});

test('it answers a message once its commit lands, with the clock still', async () => {
  const ctx = await setupTest({ workers: 'running', tasks: [{ threadID: 'tide' }] });

  ctx.script({ text: 'Hello, Robin.' }, { text: 'High tide is at six.' });

  await ctx.say('Hi.');

  await waitForQuiet();

  await ctx.post('tide', 'When is high tide?');

  await waitForQuiet();

  const chat = await ctx.readLines();
  const tide = await ctx.readLines('tide');

  expect([...chat, ...tide].map((line) => line.text)).toStrictEqual([
    'Hi.',
    'Hello, Robin.',
    'When is high tide?',
    'High tide is at six.',
  ]);
});

test('it sends a failed request again at its retry time, and not before', async () => {
  const ctx = await setupTest({ workers: 'running', settings: { retryDelayMs: 5000 } });

  ctx.script({ fail: { error: 'rate_limit', detail: 'slow down' } }, { text: 'Here now.' });

  await ctx.say('Are you there?');

  await waitForQuiet();

  ctx.advance(4999);

  await waitForQuiet();

  const before = ctx.requests.length;

  ctx.advance(1);

  await waitForQuiet();

  expect({ before, after: ctx.requests.length }).toStrictEqual({ before: 1, after: 2 });
});

test('it wakes an idle thread at the end of its wait, and not before', async () => {
  const ctx = await setupTest({
    workers: 'running',
    idleWake: { afterMs: 5000, renderText: (nowMs) => formatClockText(nowMs, 'UTC') },
  });

  ctx.script({ text: 'Hello.' }, { text: 'Still here.' });

  await ctx.say('Hi.');

  await waitForQuiet();

  ctx.advance(4999);

  await waitForQuiet();

  const before = ctx.requests.length;

  ctx.advance(1);

  await waitForQuiet();

  expect({ before, after: ctx.requests.length }).toStrictEqual({ before: 1, after: 2 });
});

test('it returns no due time for a thread that waits for a message and sets no idle wake', async () => {
  const ctx = await setupTest();
  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBeNull();
});

test('it looks again after its back-off at a turn whose thread has no model', async () => {
  const ctx = await setupTest({ modelFor: () => Promise.resolve(null) });

  await ctx.say('Pancakes for Sunday?');

  ctx.advance(1000);

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBe(1500);
});

test('it looks again after its back-off for a model on a turn that waits to retry', async () => {
  const configured = { hasModel: true };

  const ctx = await setupTest({
    keepsRetrying: true,
    modelFor: (_thread, provider) => {
      const model = configured.hasModel ? { provider, contextWindow: 200_000 } : null;

      return Promise.resolve(model);
    },
  });

  ctx.script({ fail: { error: 'rate_limit', detail: 'slow down' } });

  await ctx.say('Are you there?');
  await ctx.runWork();

  configured.hasModel = false;

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBe(500);
});

test("it looks again after its back-off at a turn whose thread's model is no longer current", async () => {
  const ctx = await setupTest({
    modelFor: (_thread, provider) =>
      Promise.resolve({
        provider,
        contextWindow: 200_000,
        isCurrent: () => Promise.resolve(false),
      }),
  });

  await ctx.say('Pancakes for Sunday?');

  const nextAtMs = await ctx.runWork();

  expect(nextAtMs).toBe(500);
});

test('it runs a tool use stopped before any of it ran again after its back-off, and not before', async () => {
  const outcomes: ToolOutcome[] = [
    {
      kind: 'stopped',
      text: 'nixie is stopping.',
      isError: true,
      sources: [],
      isPrivate: false,
      hasBegun: false,
    },
    { kind: 'done', text: 'Saved note n1.', isError: false, sources: [], isPrivate: false },
  ];

  const ctx = await setupTest({
    workers: 'running',
    tools: [
      {
        name: 'notes_write',
        description: 'Writes a note.',
        inputSchema: { type: 'object' },
        answer: () => {
          const outcome = outcomes.shift();

          invariant(outcome !== undefined, 'the tool ran more often than scripted');

          return outcome;
        },
      },
    ],
  });

  ctx.script({ calls: [{ name: 'notes_write', input: { text: 'rope' } }] }, { text: 'Saved.' });

  await ctx.say('Note rope.');

  await waitForQuiet();

  ctx.advance(499);

  await waitForQuiet();

  const before = ctx.uses.length;

  ctx.advance(1);

  await waitForQuiet();

  expect({ before, after: ctx.uses.length }).toStrictEqual({ before: 1, after: 2 });
});

test('it goes on at once with a turn that takes more steps than one round of its work takes', async () => {
  const ctx = await setupTest({ workers: 'running', tools: [buildNoteTool()] });

  ctx.script(
    {
      calls: Array.from({ length: 100 }, (_, index) => ({
        name: 'notes_write',
        input: { text: `note ${String(index)}` },
      })),
    },
    { text: 'All saved.' },
  );

  await ctx.say('Save my notes.');

  await waitForQuiet();

  const lines = await ctx.readLines();

  expect(lines.at(-1)?.text).toBe('All saved.');
});

test('it returns the earliest due time of the threads in a pool', async () => {
  const ctx = await setupTest({
    tasks: [{ threadID: 'photos' }, { threadID: 'tide' }],
    settings: { retryDelayMs: 5000 },
  });

  ctx.script(
    { fail: { error: 'rate_limit', detail: 'slow down' } },
    { fail: { error: 'rate_limit', detail: 'slow down' } },
  );

  await ctx.post('tide', 'When is high tide?');
  await ctx.runTasks();

  ctx.advance(1000);

  await ctx.post('photos', 'Sort the photos.');
  await ctx.runTasks();

  const nextAtMs = await ctx.runTasks();

  expect(nextAtMs).toBe(5000);
});

test('it looks again after its back-off at a thread that another slot of the pool runs', async () => {
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest({ tasks: [{ threadID: 'photos' }], slots: 2 });

  ctx.script({
    text: 'Sorting.',
    gate: gate.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.post('photos', 'Sort the photos.');

  const first = ctx.runTasks(1);

  await entered.promise;

  const nextAtMs = await ctx.runTasks(2);

  gate.resolve();

  await first;

  expect(nextAtMs).toBe(500);
});

test.each([
  { title: 'waits for a message', endsThread: false },
  { title: 'has ended', endsThread: true },
])(
  "it runs a pool's other thread at once when a turn end lets it go on and the first thread $title",
  async (row) => {
    const blocked = new Set(['photos']);

    const ctx = await setupTest({
      workers: 'running',
      tasks: [
        { threadID: 'photos' },
        {
          threadID: 'tide',
          isEnded: () => row.endsThread && blocked.size === 0,
          turnEnded: () => {
            blocked.clear();
          },
        },
      ],
      modelFor: (thread, provider) => {
        const model = blocked.has(thread.threadID) ? null : { provider, contextWindow: 200_000 };

        return Promise.resolve(model);
      },
    });

    ctx.script({ text: 'High tide is at six.' }, { text: 'Sorted.' });

    await ctx.post('photos', 'Sort the photos.');

    await waitForQuiet();

    await ctx.post('tide', 'When is high tide?');

    await waitForQuiet();

    const photos = await ctx.readLines('photos');

    expect(photos.at(-1)?.text).toBe('Sorted.');
  },
);
