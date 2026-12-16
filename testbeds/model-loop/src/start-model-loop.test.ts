import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import type {
  CallGateDecision,
  CallGateQuery,
  ModelRequest,
  ReplyItem,
  TurnEnded,
} from '@heynixie/model-loop';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { waitFor } from '@zgeoff/testing';
import { NOTE_TOOLS, startModelLoop } from './start-model-loop.ts';
import type { LoopHostOptions } from './start-model-loop.ts';

async function setupTest(
  replies: readonly ScriptedReply[],
  options: Partial<Omit<LoopHostOptions, 'clock' | 'provider'>> = {},
) {
  const scripted = buildScriptedProvider(replies);
  const clock = manualClock(1000);

  const host = await startModelLoop({
    clock,
    provider: scripted.provider,
    ...options,
  });

  onTestFinished(() => host.stop());

  // Each request's messages as plain text, calls as call:<name>.
  const readTexts = (index: number): string[] =>
    (scripted.requests[index]?.messages ?? []).map((message) => {
      if (message.role !== 'assistant') {
        return message.text;
      }

      return message.content
        .map((block) => (block.type === 'call' ? `call:${block.name}` : block.text))
        .join('');
    });

  const readReplies = async (): Promise<(string | null)[]> => {
    const messages = await host.readMessages();

    return messages
      .filter((message) => message.author.kind === 'sender')
      .map((message) => (message.state === 'present' ? message.text : null));
  };

  return { host, clock, requests: scripted.requests, readTexts, readReplies };
}

test('it answers a message, streams the answer and stores the transcript', async () => {
  const ctx = await setupTest([{ text: 'Tea at four suits me.' }]);

  await ctx.host.say('Shall we meet for tea at four?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();
  const transcript = await ctx.host.readTranscript();

  const streamed = ctx.host.updates.flatMap((update) =>
    update.kind === 'text-delta' ? [update.text] : [],
  );

  expect({
    replies,
    sent: ctx.readTexts(0),
    streamed: streamed.join(''),
    last: ctx.host.updates.at(-1),
    kinds: transcript.map((entry) => entry.kind),
  }).toMatchObject({
    replies: ['Tea at four suits me.'],
    sent: ['Shall we meet for tea at four?'],
    streamed: 'Tea at four suits me.',
    last: { kind: 'turn-ended', outcome: 'finished' },
    kinds: ['input', 'request-started', 'message', 'turn-ended'],
  });
});

test('it sends the next message on the same transcript and skips its own replies', async () => {
  const ctx = await setupTest([{ text: 'Hello.' }, { text: 'Fine, thanks.' }]);

  await ctx.host.say('Hi there.');
  await ctx.host.runWorkers();
  await ctx.host.say('How are you?');
  await ctx.host.runWorkers();

  expect(ctx.readTexts(1)).toStrictEqual(['Hi there.', 'Hello.', 'How are you?']);
  expect(ctx.requests).toHaveLength(2);
});

test("it runs a tool call through the assistant's grant, sends its result back and keeps the progress text", async () => {
  const ctx = await setupTest([
    { text: 'Noting it.', calls: [{ name: 'notes_write', input: { text: 'buy oat milk' } }] },
    { text: 'Noted.' },
  ]);

  await ctx.host.say('Remember to buy oat milk.');
  await ctx.host.runWorkers();

  const notes = await ctx.host.readNotes();
  const replies = await ctx.readReplies();

  expect(notes).toStrictEqual(['buy oat milk']);

  expect(ctx.requests[1]?.messages.at(-1)).toMatchObject({
    role: 'result',
    name: 'notes_write',
    isError: false,
  });

  expect(replies).toStrictEqual(['Noting it.', 'Noted.']);
});

test('it tells the model a call its grant leaves out is refused, and never runs it', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_clear', input: {} }] },
    { text: 'I may not clear notes.' },
  ]);

  await ctx.host.say('Clear my notes.');
  await ctx.host.runWorkers();

  expect(ctx.requests[1]?.messages.at(-1)).toMatchObject({
    role: 'result',
    isError: true,
    text: 'You may not call notes.clear.',
  });
});

test('it tells the model a held call waits for the owner, and the owner settles it', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the safe code' } }] },
      { text: 'That waits for your approval.' },
    ],
    { holdWord: 'safe' },
  );

  await ctx.host.say('Note the safe code.');
  await ctx.host.runWorkers();

  const before = await ctx.host.readNotes();

  const [hold] = ctx.host.holds();

  const settled = await ctx.host.settle(hold?.holdID ?? '', 'approve');
  const after = await ctx.host.readNotes();

  expect(ctx.readTexts(1).at(-1)).toContain("waits for the owner's approval");

  expect({ before, hold, settled, after }).toMatchObject({
    before: [],
    hold: { operation: 'notes.write' },
    settled: { kind: 'done' },
    after: ['the safe code'],
  });
});

test('it tells only the task whose call held what the owner decided, once, while the conversation goes on', async () => {
  const tasks: { taskID: string; brief: string }[] = [];
  const brief = 'Note the safe code.';

  const isTask = (request: ModelRequest): boolean =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const notice = 'waited for the owner';

  const isSettled = (request: ModelRequest): boolean =>
    request.messages.some((message) => message.role === 'user' && message.text.includes(notice));

  const ctx = await setupTest(
    [
      {
        calls: [{ name: 'notes_write', input: { text: 'the safe code' } }],
        when: (request) => isTask(request) && !isSettled(request),
      },
      {
        text: 'That waits for approval.',
        when: (request) => isTask(request) && !isSettled(request),
      },
      { text: 'Hello from the conversation.', when: (request) => !isTask(request) },
      { text: 'The code is noted.', when: isSettled },
      { text: 'The task noted it.', when: (request) => !isTask(request) },
    ],
    { holdWord: 'safe', tasks },
  );

  tasks.push({ taskID: 'safe', brief });

  await ctx.host.runWorkers();
  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.settle(hold?.holdID ?? '', 'approve');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const notices = ctx.requests.flatMap((request) =>
    request.messages.flatMap((message) =>
      message.role === 'user' && message.text.includes(notice)
        ? [{ thread: isTask(request) ? 'task' : 'conversation', text: message.text }]
        : [],
    ),
  );

  expect({ notes: await ctx.host.readNotes(), notices }).toStrictEqual({
    notes: ['the safe code'],
    notices: [
      {
        thread: 'task',
        text: 'Your call to notes.write that waited for the owner was approved, and it ran.',
      },
    ],
  });
});

test('it tells the model once that the owner rejected its held call, across a restart', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the safe code' } }] },
      { text: 'That waits for your approval.' },
      { text: 'Understood, I will not note it.' },
    ],
    { holdWord: 'safe' },
  );

  await ctx.host.say('Note the safe code.');
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.settle(hold?.holdID ?? '', 'reject');
  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();

  expect({
    notes: await ctx.host.readNotes(),
    requests: ctx.requests.length,
    last: ctx.requests.at(-1)?.messages.at(-1),
  }).toStrictEqual({
    notes: [],
    requests: 3,
    last: {
      role: 'user',
      text: 'Your call to notes.write that waited for the owner was rejected by the owner, so it did not run.',
    },
  });
});

test('it ends a request that a restart cut as interrupted and answers once on the next start', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest([
    { text: 'Half an answer that never lands.', gate: gate.promise },
    { text: 'The whole answer.' },
  ]);

  await ctx.host.say('Tell me something.');

  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();
  const transcript = await ctx.host.readTranscript();

  expect(replies).toStrictEqual(['The whole answer.']);
  expect(ctx.requests).toHaveLength(2);
  expect(transcript.map((entry) => entry.kind)).toContain('request-ended');
});

test('it stops a streaming request on an interrupt, posts nothing, and answers the next message', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest([
    { text: 'A long story about ', gate: gate.promise },
    { text: 'Short answer.' },
  ]);

  await ctx.host.say('Tell me a long story.');

  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const interrupted = await ctx.host.interrupt();

  await ctx.host.idle();

  const silent = await ctx.readReplies();

  await ctx.host.say('Something short then.');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  const ends = ctx.host.updates.filter((update) => update.kind === 'turn-ended');

  expect({ interrupted, silent, replies, ends }).toMatchObject({
    interrupted: { kind: 'interrupted' },
    silent: [],
    replies: ['Short answer.'],
    ends: [{ outcome: 'interrupted' }, { outcome: 'finished' }],
  });
});

test('it compacts at the threshold, opens the next request with the summary, and erases the summary with a forgotten message', async () => {
  const ctx = await setupTest(
    [
      {
        text: 'Pancakes it is.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'We settled on pancakes for Sunday.' },
      { text: 'Maple syrup, then.' },
    ],
    { settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  const first = await ctx.host.say('Pancakes for Sunday breakfast?');

  await ctx.host.runWorkers();
  await ctx.host.say('Which syrup?');
  await ctx.host.runWorkers();

  const instruction = ctx.readTexts(1).at(-1);
  const opening = ctx.readTexts(2);

  await ctx.host.forgetMessage(first);

  const transcript = await ctx.host.readTranscript();

  const compacted = transcript.find((entry) => entry.kind === 'compacted');

  expect(instruction).toContain('Write the summary to yourself');
  expect(opening[0]).toContain('We settled on pancakes for Sunday.');
  expect(opening.at(-1)).toBe('Which syrup?');
  expect(compacted?.text).toBeNull();
  expect(ctx.host.readStoreText()).not.toContain('We settled on pancakes');
});

test("it erases the transcript's copy of a forgotten message and tells the model it was forgotten", async () => {
  const ctx = await setupTest([{ text: 'Noted.' }, { text: 'Sure.' }]);
  const secret = await ctx.host.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.host.runWorkers();

  // Every event that is the message or copies it, with whether its sealed payload is still there.
  const copies = ctx.host
    .readHistory()
    .filter(
      (event) =>
        event.subject.id === secret ||
        event.references.some((reference) => reference.target.id === secret),
    );

  const readStates = () => {
    const states = new Map(
      ctx.host.readHistory().map((event) => [event.eventID, event.payload.kind]),
    );

    return copies.map((event) => [event.kind, states.get(event.eventID)]);
  };

  const before = readStates();

  await ctx.host.forgetMessage(secret);
  await ctx.host.say('What else?');
  await ctx.host.runWorkers();

  expect(ctx.readTexts(1)[0]).toBe('(This message was forgotten.)');

  expect({ before, after: readStates() }).toStrictEqual({
    before: copies.map((event) => [event.kind, 'present']),
    after: copies.map((event) => [event.kind, 'erased']),
  });

  expect(copies.map((event) => event.kind)).toStrictEqual(['conversation.posted', 'loop.input']);
});

test('it fails the turn on a refused credential and tells the owner how to get past it', async () => {
  const ctx = await setupTest([{ fail: { error: 'auth', detail: 'invalid key' } }]);

  await ctx.host.say('Hello?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect(replies).toStrictEqual([
    'nixie could not answer: the model provider refused the credential. Check the model key, then write again.',
  ]);

  expect(ctx.host.updates.at(-1)).toMatchObject({ kind: 'turn-ended', outcome: 'failed' });
});

test('it waits out the retry delay after a rate limit, then sends the request again', async () => {
  const ctx = await setupTest(
    [{ fail: { error: 'rate_limit', detail: 'slow down' } }, { text: 'Here now.' }],
    { settings: { retryDelayMs: 5000 } },
  );

  await ctx.host.say('Are you there?');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const early = ctx.requests.length;

  ctx.clock.advance(5000);

  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect({ early, sent: ctx.requests.length, replies }).toStrictEqual({
    early: 1,
    sent: 2,
    replies: ['Here now.'],
  });
});

test('it gives the turn the context a reader returns, once', async () => {
  const ctx = await setupTest([{ text: 'Blue it is.' }], {
    context: [
      (query) =>
        Promise.resolve([
          { title: 'Memory', text: `The owner likes blue. Asked: ${query.text}`, sources: [] },
        ]),
    ],
  });

  await ctx.host.say('Pick a colour.');
  await ctx.host.runWorkers();

  expect(ctx.readTexts(0)).toStrictEqual([
    'Pick a colour.',
    '## Memory\n\nThe owner likes blue. Asked: Pick a colour.',
  ]);
});

test('it answers the conversation while a task that joined later holds its own request open', async () => {
  const gate = Promise.withResolvers<void>();
  const tasks: { taskID: string; brief: string }[] = [];
  const brief = 'Sort the photos.';

  const isPhotoTask = (request: ModelRequest): boolean =>
    request.messages.some((message) => message.role === 'user' && message.text === brief);

  const ctx = await setupTest(
    [
      { text: 'Sorting.', gate: gate.promise, when: isPhotoTask },
      { text: 'Hello from the conversation.', when: (request) => !isPhotoTask(request) },
      { text: 'Photos sorted.', when: isPhotoTask },
    ],
    { tasks },
  );

  tasks.push({ taskID: 'photos', brief });
  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.host.say('Hi.');

  ctx.host.advance();

  await waitFor(async () => {
    const replies = await ctx.readReplies();

    expect(replies).toStrictEqual(['Hello from the conversation.']);
  });

  gate.resolve();

  await ctx.host.idle();

  const replies = await ctx.readReplies();

  expect(replies).toContain('Sorting.');
});

test('it erases a summary when the owner forgets an assistant reply it holds', async () => {
  const ctx = await setupTest(
    [
      {
        text: 'The spare key is under the blue pot.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'Summary: the spare key is under the blue pot.' },
      { text: 'Noted.' },
    ],
    { settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Where is the spare key?');
  await ctx.host.runWorkers();
  await ctx.host.say('Thanks.');
  await ctx.host.runWorkers();

  const messages = await ctx.host.readMessages();

  const reply = messages.find(
    (message) => message.state === 'present' && message.text.includes('blue pot'),
  );

  await ctx.host.forgetMessage(reply?.messageID ?? '');

  const transcript = await ctx.host.readTranscript();

  const compacted = transcript.find((entry) => entry.kind === 'compacted');

  expect(compacted?.text).toBeNull();
  expect(ctx.host.readStoreText()).not.toContain('blue pot');
});

test("it copies a tool result's sources, so forgetting a source erases the result", async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: 'call the plumber' } }] },
    { text: 'Noted.' },
  ]);

  await ctx.host.say('Remember to call the plumber.');
  await ctx.host.runWorkers();

  const ended = ctx.host.readHistory().find((event) => event.kind === 'loop.call-ended');

  expect(ended?.references).toMatchObject([{ role: 'copies', target: { type: 'notes.item' } }]);
});

test('it erases the call the model wrote when the owner forgets the item it made', async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: 'the gate code is QX7ZK-GATE-4417-WREN' } }] },
    { text: 'Noted.' },
    { text: 'I no longer have it.' },
  ]);

  await ctx.host.say('Note the gate code.');
  await ctx.host.runWorkers();

  const kept = await ctx.host.readTranscript();

  const ended = ctx.host.readHistory().find((event) => event.kind === 'loop.call-ended');
  const sources: unknown = ended?.open?.['sources'];
  const source: unknown = Array.isArray(sources) ? sources.at(0) : undefined;

  const noteID =
    typeof source === 'object' && source !== null && 'id' in source && typeof source.id === 'string'
      ? source.id
      : '';

  await ctx.host.forgetNote(noteID);
  await ctx.host.say('What was the code?');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  const sent = ctx.requests[2]?.messages.slice(1, 3) ?? [];
  const [answer] = sent;
  const call = answer?.role === 'assistant' ? answer.content[0] : undefined;

  expect({
    wasInTranscript: JSON.stringify(kept).includes('QX7ZK-GATE-4417-WREN'),
    isInTranscript: JSON.stringify(transcript).includes('QX7ZK-GATE-4417-WREN'),
    input: call?.type === 'call' ? call.input : null,
    result: sent[1],
  }).toStrictEqual({
    wasInTranscript: true,
    isInTranscript: false,
    input: {},
    result: {
      role: 'result',
      callID: call?.type === 'call' ? call.id : '',
      name: 'notes_write',
      isError: false,
      text: '(This result was forgotten.)',
    },
  });
});

test("it hands the model's raw input to the operation's own parse", async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: 5 } }] },
    { text: 'That failed.' },
  ]);

  await ctx.host.say('Note the number five.');
  await ctx.host.runWorkers();

  expect(ctx.requests[1]?.messages.at(-1)).toMatchObject({
    role: 'result',
    isError: true,
    text: 'The input was refused: set text',
  });
});

test('it summarises the transcript after an overflow and answers the turn on the summary', async () => {
  const ctx = await setupTest([
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'The owner asked what time the market opens.' },
    { text: 'It opens at eight.' },
  ]);

  await ctx.host.say('When does the market open?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect(ctx.readTexts(1).at(-1)).toContain('Write the summary to yourself');
  expect(ctx.readTexts(2)[0]).toContain('The owner asked what time the market opens.');
  expect(replies).toStrictEqual(['It opens at eight.']);
});

test('it carries the previous summary into the next compaction', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest(
    [
      { text: 'Lunch is at noon.', usage },
      { text: 'First summary: lunch is at noon.' },
      { text: 'The library closes at six.', usage },
      { text: 'Second summary.' },
      { text: 'Noted.' },
    ],
    { settings: { contextWindow: 1000, compactionThreshold: 0.8, summaryTokens: 100 } },
  );

  await ctx.host.say('When is lunch?');
  await ctx.host.runWorkers();

  for (const shelf of ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']) {
    await ctx.host.say(`The ${shelf} shelf holds ${'a long title, '.repeat(45)}`);
  }

  await ctx.host.runWorkers();
  await ctx.host.say('Thanks.');
  await ctx.host.runWorkers();

  expect(ctx.readTexts(3)[0]).toContain('First summary: lunch is at noon.');
});

test("it marks a task thread's final reply final and hands the thread its turn end in that commit", async () => {
  const seen: (ReplyItem | TurnEnded)[] = [];

  const ctx = await setupTest(
    [
      {
        text: 'Writing it down.',
        calls: [{ name: 'notes_write', input: { text: 'tide at six' } }],
      },
      { text: 'The tide turns at six.' },
    ],
    { tasks: [{ taskID: 'tide', brief: 'Find when the tide turns.', seen }] },
  );

  await ctx.host.runWorkers();

  expect(seen).toStrictEqual([
    { key: expect.any(String), text: 'Writing it down.', final: false },
    { key: expect.any(String), text: 'The tide turns at six.', final: true },
    { turnID: expect.any(String), outcome: 'finished' },
  ]);
});

test("it rolls back a task's final reply when the thread's turn end throws, and delivers it once on a later pass", async () => {
  const seen: (ReplyItem | TurnEnded)[] = [];

  const ctx = await setupTest(
    [{ text: 'The kettle is descaled.' }, { text: 'The kettle is descaled.' }],
    {
      tasks: [{ taskID: 'kettle', brief: 'Descale the kettle.', seen, endThrows: { count: 1 } }],
    },
  );

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect({
    taskRequests: ctx.requests.filter((request) =>
      request.messages.some(
        (message) => message.role === 'user' && message.text === 'Descale the kettle.',
      ),
    ).length,
    replies,
    ends: seen.filter((item) => 'outcome' in item),
  }).toStrictEqual({
    taskRequests: 2,
    replies: ['The kettle is descaled.'],
    ends: [{ turnID: expect.any(String), outcome: 'finished' }],
  });
});

test("it hands a task thread's turn end the outcome of a failed turn, after the failure notice", async () => {
  const seen: (ReplyItem | TurnEnded)[] = [];

  const ctx = await setupTest([{ fail: { error: 'auth', detail: 'the key was refused' } }], {
    tasks: [{ taskID: 'bills', brief: 'Pay the bills.', seen }],
  });

  await ctx.host.runWorkers();

  expect(seen).toStrictEqual([
    { key: expect.any(String), text: expect.any(String), final: true },
    { turnID: expect.any(String), outcome: 'failed' },
  ]);
});

test('it offers a task thread only its own tools', async () => {
  const ctx = await setupTest([{ text: 'Done.' }], {
    tasks: [
      {
        taskID: 'plants',
        brief: 'Water the plants.',
        tools: NOTE_TOOLS.filter((tool) => tool.name === 'notes_write'),
      },
    ],
  });

  await ctx.host.runWorkers();

  expect(ctx.requests[0]?.tools.map((tool) => tool.name)).toStrictEqual(['notes_write']);
});

test("it gives each thread its own system prompt, and a thread that sets none the loop's", async () => {
  const ctx = await setupTest(
    [
      {
        text: 'Watered.',
        when: (request) =>
          request.messages.some(
            (message) => message.role === 'user' && message.text === 'Water the plants.',
          ),
      },
      {
        text: 'Fed.',
        when: (request) =>
          request.messages.some(
            (message) => message.role === 'user' && message.text === 'Feed the cat.',
          ),
      },
      {
        text: 'Hello.',
        when: (request) =>
          request.messages.some((message) => message.role === 'user' && message.text === 'Hi.'),
      },
    ],
    {
      tasks: [
        { taskID: 'plants', brief: 'Water the plants.', system: 'You are the plants task.' },
        { taskID: 'cat', brief: 'Feed the cat.' },
      ],
    },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();

  const systems = ctx.requests.map((request) => {
    const [first] = request.messages;

    return [first?.role === 'user' ? first.text : null, request.system];
  });

  expect(systems).toIncludeSameMembers([
    ['Water the plants.', 'You are the plants task.'],
    ['Feed the cat.', 'You are a helpful assistant.'],
    ['Hi.', 'You are a helpful assistant.'],
  ]);
});

test('it stops a call its gate stops, shows the model the gate text, and passes later gates only what the model received', async () => {
  const queries: CallGateQuery[] = [];

  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'Buy seeds.' } }] },
      { calls: [{ name: 'notes_clear', input: {} }] },
      { calls: [{ name: 'notes_write', input: { text: 'Buy seeds.' } }] },
      { text: 'Written.' },
    ],
    {
      gate: (query) => {
        queries.push(query);

        const shown = query.seen.some((ref) => ref.type === 'skill' && ref.id === 'garden');

        const decision: CallGateDecision =
          query.name !== 'notes_write' || shown
            ? { kind: 'run' }
            : {
                kind: 'stop',
                text: 'notes_write did not run. Follow the garden skill first.',
                sources: [{ type: 'skill', id: 'garden' }],
              };

        return Promise.resolve(decision);
      },
    },
  );

  await ctx.host.say('Note the seeds.');
  await ctx.host.runWorkers();

  const notes = await ctx.host.readNotes();

  expect({
    notes,
    gated: ctx.readTexts(1).at(-1),
    seen: queries.map((query) => [query.name, query.seen]),
  }).toStrictEqual({
    notes: ['Buy seeds.'],
    gated: 'notes_write did not run. Follow the garden skill first.',
    seen: [
      ['notes_write', []],
      ['notes_clear', [{ type: 'skill', id: 'garden' }]],
      ['notes_write', [{ type: 'skill', id: 'garden' }]],
    ],
  });
});
