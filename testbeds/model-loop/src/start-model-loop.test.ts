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

test("it erases the transcript's copy of a forgotten message and renews the transcript without it", async () => {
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

  expect(ctx.readTexts(1)).toStrictEqual([
    expect.stringContaining('nixie cleared your transcript after something was forgotten'),
    'What else?',
  ]);

  expect(ctx.readTexts(1)[0]).not.toContain('QX7ZK');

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

  expect({
    wasInTranscript: JSON.stringify(kept).includes('QX7ZK-GATE-4417-WREN'),
    isInTranscript: JSON.stringify(transcript).includes('QX7ZK-GATE-4417-WREN'),
    isSent: JSON.stringify(ctx.requests[2]).includes('QX7ZK-GATE-4417-WREN'),
    texts: ctx.readTexts(2),
  }).toStrictEqual({
    wasInTranscript: true,
    isInTranscript: false,
    isSent: false,
    texts: [
      expect.stringContaining('[The owner, 1970-01-01T00:00:01.000Z]\nNote the gate code.'),
      'What was the code?',
    ],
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

test('it clears the words the model restated when the owner forgets the message they came from, and keeps the delivered reply', async () => {
  const ctx = await setupTest([{ text: 'Got it: the gate code is 4417.' }]);
  const message = await ctx.host.say('The gate code is 4417.');

  await ctx.host.runWorkers();
  await ctx.host.forgetMessage(message);
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    isInTranscript: JSON.stringify(transcript).includes('4417'),
    isCleared: transcript.some((entry) => entry.kind === 'cleared'),
    replies: await ctx.readReplies(),
  }).toStrictEqual({
    isInTranscript: false,
    isCleared: true,
    replies: ['Got it: the gate code is 4417.'],
  });
});

test("it clears an ended task's transcript after a forget it never read", async () => {
  const tasks: { taskID: string; brief: string }[] = [
    { taskID: 'photos', brief: 'Sort the photos from the beach trip.' },
  ];

  const ctx = await setupTest([{ text: 'Sorted the beach photos.' }, { text: 'Good.' }], { tasks });

  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  tasks.length = 0;

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript('task-photos');

  expect({
    isInTranscript: JSON.stringify(transcript).includes('beach'),
    isCleared: transcript.some((entry) => entry.kind === 'cleared'),
  }).toStrictEqual({ isInTranscript: false, isCleared: true });
});

test('it keeps a summary the forget does not reach and opens the next request with it and the recent messages', async () => {
  const ctx = await setupTest(
    [
      {
        text: 'Pancakes it is.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'We settled on pancakes for Sunday.' },
      { text: 'Maple syrup, then.' },
      { text: 'Coffee too.' },
    ],
    { settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Pancakes for Sunday breakfast?');
  await ctx.host.runWorkers();
  await ctx.host.say('Which syrup?');
  await ctx.host.runWorkers();

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);
  await ctx.host.say('And coffee?');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect(ctx.readTexts(3)).toStrictEqual([
    expect.stringContaining('We settled on pancakes for Sunday.'),
    expect.stringContaining('Which syrup?\n\n[You, 1970-01-01T00:00:01.002Z]\nMaple syrup, then.'),
    'And coffee?',
  ]);

  expect(transcript.find((entry) => entry.kind === 'compacted')?.text).toContain('pancakes');
});

test("it reads no forget into the loop's own upkeep or a settled hold", async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'water the ferns' } }] },
      { text: 'Noted.' },
      { calls: [{ name: 'notes_write', input: { text: 'the safe word' } }] },
      { text: 'That waits for your approval.' },
    ],
    { holdWord: 'safe' },
  );

  await ctx.host.say('Remind me to water the ferns.');
  await ctx.host.runWorkers();
  await ctx.host.say('Note the safe word.');
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.settle(hold?.holdID ?? '', 'approve');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    erasures: ctx.host.readHistory().filter((event) => event.kind === 'events.erased').length,
    isCleared: transcript.some((entry) => entry.kind === 'cleared'),
    isReadable: transcript.find((entry) => entry.kind === 'input')?.text !== null,
  }).toStrictEqual({ erasures: 2, isCleared: false, isReadable: true });
});

test('it tells the model what the owner decided on a held call when the turn renews after a forget', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'water the ferns' } }] },
      { text: 'Noted.' },
      { calls: [{ name: 'notes_write', input: { text: 'the safe word' } }] },
      { text: 'That waits for your approval.' },
      { text: 'It is noted now.' },
    ],
    { holdWord: 'safe' },
  );

  await ctx.host.say('Remind me to water the ferns.');
  await ctx.host.runWorkers();
  await ctx.host.say('Note the safe word.');
  await ctx.host.runWorkers();

  const ferns = ctx.host.readHistory().find((event) => event.kind === 'notes.written');

  await ctx.host.forgetNote(ferns?.subject.id ?? '');
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.settle(hold?.holdID ?? '', 'approve');
  await ctx.host.runWorkers();

  const texts = ctx.readTexts(ctx.requests.length - 1);

  expect({
    requests: ctx.requests.length,
    isRenewed: texts.some((text) => text.includes('Remind me to water the ferns.')),
    notice: texts.at(-1),
  }).toStrictEqual({
    requests: 5,
    isRenewed: true,
    notice: expect.stringContaining('was approved, and it ran.'),
  });
});

test('it erases the input of a held write the owner approved once the owner forgets what it made', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the safe holds three rings' } }] },
      { text: 'That waits for your approval.' },
    ],
    { holdWord: 'safe' },
  );

  await ctx.host.say('Note what the safe holds.');
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.settle(hold?.holdID ?? '', 'approve');

  const written = ctx.host.readHistory().find((event) => event.kind === 'notes.written');

  await ctx.host.forgetNote(written?.subject.id ?? '');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect(JSON.stringify(transcript)).not.toContain('three rings');
});

test('it erases a write cut off before its result, and the summary that holds it, once the owner forgets what it made', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the bike lock is 2290' } }] },
      {
        text: 'I may have noted it.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'A note about the bike lock may exist.' },
      { text: 'Okay.' },
    ],
    { cutAfterCall: { count: 1 }, settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Note the bike lock code.');
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.say('Anything else?');
  await ctx.host.runWorkers();

  const before = await ctx.host.readTranscript();

  const summarised = before.find((entry) => entry.kind === 'compacted');
  const written = ctx.host.readHistory().find((event) => event.kind === 'notes.written');

  await ctx.host.forgetNote(written?.subject.id ?? '');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    ended: transcript.find((entry) => entry.kind === 'call-ended')?.detail['outcome'],
    unlinked: summarised?.detail['unlinked'],
    summary: transcript.find((entry) => entry.kind === 'compacted')?.text,
    isInTranscript: JSON.stringify(transcript).includes('2290'),
  }).toStrictEqual({ ended: 'unknown', unlinked: true, summary: null, isInTranscript: false });
});

test('it clears an answer whose request started before a forget, and renews the next turn from the thread', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest([
    { text: 'A slow answer about oats.', gate: gate.promise },
    { text: 'Next.' },
  ]);

  await ctx.host.say('Tell me about oats.');

  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);

  gate.resolve();

  await ctx.host.idle();
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  await ctx.host.say('Again.');
  await ctx.host.runWorkers();

  expect({
    answer: transcript.find((entry) => entry.kind === 'message')?.text,
    replies: await ctx.readReplies(),
    texts: ctx.readTexts(1),
  }).toStrictEqual({
    answer: null,
    replies: ['A slow answer about oats.', 'Next.'],
    texts: [expect.stringContaining('A slow answer about oats.'), 'Again.'],
  });
});

test('it drops a later summary that inherits an untraced call at an unrelated forget, keeps the replies, and says so in the renewal', async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the shed key is under the pot' } }] },
      {
        text: 'I may have noted it.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'A note about the shed key may exist.' },
      {
        text: 'Okay.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'Earlier: a shed key note may exist; then the owner checked in.' },
      { text: 'Sure.' },
      { text: 'Fine.' },
    ],
    { cutAfterCall: { count: 1 }, settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Note where the shed key is.');
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();
  await ctx.host.say('Anything else?');
  await ctx.host.runWorkers();
  await ctx.host.say('Still there?');
  await ctx.host.runWorkers();

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);
  await ctx.host.say('One more thing.');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    summaries: transcript
      .filter((entry) => entry.kind === 'compacted')
      .map((entry) => [entry.detail['unlinked'], entry.text]),
    cleared: transcript.find((entry) => entry.kind === 'cleared')?.detail['untracedSummaries'],
    renewal: ctx.readTexts(6)[0],
    replies: await ctx.readReplies(),
  }).toStrictEqual({
    summaries: [
      [true, null],
      [true, null],
    ],
    cleared: 2,
    renewal: expect.stringContaining('Your summary of earlier messages is gone too'),
    replies: ['I may have noted it.', 'Okay.', 'Sure.', 'Fine.'],
  });
});

test("it hides a private note's words, and the turn after them, from the owner's transcript, and still sends them to the model", async () => {
  const ctx = await setupTest([
    { calls: [{ name: 'notes_write', input: { text: 'private: the diary key is in the boot' } }] },
    { text: 'Kept that to myself: the diary key is in the boot.' },
    { text: 'Hello again.' },
  ]);

  await ctx.host.say('Keep a private note.');
  await ctx.host.runWorkers();
  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    isShown: JSON.stringify(transcript).includes('diary key'),
    hidden: transcript
      .filter((entry) => ['message', 'call-input', 'call-ended'].includes(entry.kind))
      .map((entry) => [entry.kind, entry.text === null]),
    sent: ctx.readTexts(2).some((text) => text.includes('diary key')),
  }).toStrictEqual({
    isShown: false,
    hidden: [
      ['message', false],
      ['call-input', true],
      ['call-ended', true],
      ['call-input', true],
      ['message', true],
      ['message', false],
    ],
    sent: true,
  });
});

test('it renews from an older readable summary and the messages after it when a forget drops a newer untraced one', async () => {
  const ctx = await setupTest(
    [
      {
        text: 'Pancakes it is.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'The owner wants pancakes on Sunday.' },
      { calls: [{ name: 'notes_write', input: { text: 'the safe holds the deeds' } }] },
      {
        text: 'That waits for your approval.',
        usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'A held note about the safe.' },
      { text: 'Bread too.' },
      { text: 'Jam, yes.' },
    ],
    { holdWord: 'safe', settings: { contextWindow: 1000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Pancakes on Sunday?');
  await ctx.host.runWorkers();
  await ctx.host.say('Note what the safe holds.');
  await ctx.host.runWorkers();
  await ctx.host.say('Bread?');
  await ctx.host.runWorkers();

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);
  await ctx.host.say('And jam?');
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

  expect({
    summaries: transcript
      .filter((entry) => entry.kind === 'compacted')
      .map((entry) => [entry.detail['unlinked'], entry.text === null]),
    sent: ctx.readTexts(ctx.requests.length - 1),
  }).toStrictEqual({
    summaries: [
      [false, false],
      [true, true],
    ],
    sent: [
      expect.stringContaining('The owner wants pancakes on Sunday.'),
      expect.stringContaining('[The owner, 1970-01-01T00:00:01.001Z]\nNote what the safe holds.'),
      'And jam?',
    ],
  });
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

test('it opens a turn for a wake with no message waiting, with the wake text and no context', async () => {
  const ctx = await setupTest([{ text: 'Morning.' }], {
    canEndSilently: true,
    context: [
      () => Promise.resolve([{ title: 'Memory', text: 'The owner likes plums.', sources: [] }]),
    ],
  });

  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();

  expect(ctx.readTexts(0)).toStrictEqual(["It's 09:30."]);
});

test("it opens one turn for the owner's decision and drops a wake queued before it", async () => {
  const ctx = await setupTest(
    [
      { calls: [{ name: 'notes_write', input: { text: 'the safe code' } }] },
      { calls: [{ name: 'turn_end_silently', input: {} }] },
      { text: 'Understood, I will not note it.' },
      { text: 'Morning.' },
    ],
    { holdWord: 'safe', canEndSilently: true },
  );

  await ctx.host.wake('clock-1', "It's 09:00.");
  await ctx.host.runWorkers();

  const [hold] = ctx.host.holds();

  await ctx.host.wake('clock-2', "It's 09:30.");
  await ctx.host.settle(hold?.holdID ?? '', 'reject');
  await ctx.host.runWorkers();
  await ctx.host.restart();
  await ctx.host.runWorkers();

  expect({ requests: ctx.requests.length, sent: ctx.readTexts(2).slice(-1) }).toStrictEqual({
    requests: 3,
    sent: [
      'Your call to notes.write that waited for the owner was rejected by the owner, so it did not run.',
    ],
  });
});

test('it ends a woken turn with nothing sent and leaves that turn out of the next request', async () => {
  const ctx = await setupTest(
    [{ calls: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Hello.' }],
    { canEndSilently: true },
  );

  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();
  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect({ replies, requests: ctx.requests.length, next: ctx.readTexts(1) }).toStrictEqual({
    replies: ['Hello.'],
    requests: 2,
    next: ['Hi.'],
  });
});

test('it keeps a woken turn that ended silently in the stored transcript', async () => {
  const ctx = await setupTest([{ calls: [{ name: 'turn_end_silently', input: {} }] }], {
    canEndSilently: true,
  });

  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();

  const transcript = await ctx.host.readTranscript();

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
  const ctx = await setupTest([{ text: 'Hello.' }, { text: 'Hello again.' }]);
  const silent = await setupTest([{ text: 'Hello.' }], { canEndSilently: true });

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await silent.host.say('Hi.');
  await silent.host.runWorkers();

  expect([
    ctx.requests[0]?.tools.map((tool) => tool.name),
    silent.requests[0]?.tools.map((tool) => tool.name),
  ]).toStrictEqual([
    NOTE_TOOLS.map((tool) => tool.name),
    [...NOTE_TOOLS.map((tool) => tool.name), 'turn_end_silently'],
  ]);
});

test('it refuses a silent end in a turn that holds a message from the owner, and the model replies', async () => {
  const ctx = await setupTest(
    [{ calls: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Here.' }],
    { canEndSilently: true },
  );

  await ctx.host.say('Are you there?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  expect({ replies, result: ctx.requests[1]?.messages.at(-1) }).toMatchObject({
    replies: ['Here.'],
    result: { role: 'result', name: 'turn_end_silently', isError: true },
  });
});

test('it drops a wake that waits beside a message, and answers the message alone', async () => {
  const ctx = await setupTest([{ text: 'Hello.' }], { canEndSilently: true });

  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  expect({ requests: ctx.requests.length, sent: ctx.readTexts(0) }).toStrictEqual({
    requests: 1,
    sent: ['Hi.'],
  });
});

test('it wakes the thread once for a wake key queued twice', async () => {
  const ctx = await setupTest([{ text: 'Morning.' }, { text: 'Again.' }], { canEndSilently: true });

  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();
  await ctx.host.runWorkers();

  expect({ requests: ctx.requests.length, sent: ctx.readTexts(0) }).toStrictEqual({
    requests: 1,
    sent: ["It's 09:30."],
  });
});

test('it gives no idle time before the first turn or while a wake waits, and the last turn end after', async () => {
  const ctx = await setupTest([{ text: 'Hello.' }], { canEndSilently: true });
  const before = await ctx.host.readIdleSinceMs();

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();

  const ended = await ctx.host.readIdleSinceMs();

  const endedAtMs = ctx.clock.now();

  await ctx.host.wake('clock-1', "It's 09:30.");

  const waiting = await ctx.host.readIdleSinceMs();

  expect([before, ended, waiting]).toStrictEqual([null, endedAtMs, null]);
});

test('it gives no idle time while a turn is open', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest([{ text: 'A slow answer.', gate: gate.promise }]);

  onTestFinished(() => {
    gate.resolve();
  });

  await ctx.host.say('Hi.');

  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const idleSinceMs = await ctx.host.readIdleSinceMs();

  expect(idleSinceMs).toBeNull();
});

test('it keeps a summary made in a woken turn that ends silently, and sends the next turn the same conversation', async () => {
  const ctx = await setupTest(
    [
      {
        text: 'Pancakes it is.',
        usage: { inputTokens: 90_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { text: 'We settled on pancakes for Sunday.' },
      { calls: [{ name: 'turn_end_silently', input: {} }] },
      { text: 'Maple syrup, then.' },
    ],
    { canEndSilently: true, settings: { contextWindow: 100_000, compactionThreshold: 0.8 } },
  );

  await ctx.host.say('Pancakes for Sunday breakfast?');
  await ctx.host.runWorkers();
  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();
  await ctx.host.say('Which syrup?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  const woken = ctx.readTexts(2);

  expect({
    replies,
    requests: ctx.requests.length,
    summarised: ctx.readTexts(1).slice(0, -1),
    summary: ctx.readTexts(3)[0]?.includes('We settled on pancakes for Sunday.'),
    next: ctx.readTexts(3),
    sameSummary: ctx.requests[3]?.cacheKey === ctx.requests[2]?.cacheKey,
  }).toStrictEqual({
    replies: ['Pancakes it is.', 'Maple syrup, then.'],
    requests: 4,
    summarised: ['Pancakes for Sunday breakfast?', 'Pancakes it is.'],
    summary: true,
    next: [...woken.filter((text) => text !== "It's 09:30."), 'Which syrup?'],
    sameSummary: true,
  });
});

test('it tells the owner once when a woken turn fails, and gives no idle time until another turn ends', async () => {
  const ctx = await setupTest(
    [
      { text: 'Hello.' },
      {
        text: 'Back again.',
        when: (request) =>
          request.messages.some(
            (message) => message.role === 'user' && message.text === 'Still there?',
          ),
      },
    ],
    { canEndSilently: true, settings: { retryDelayMs: 1 } },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.wake('clock-1', "It's 09:30.");

  await waitFor(async () => {
    ctx.host.advance();

    const sofar = await ctx.readReplies();

    expect(sofar).toHaveLength(2);
  });

  const afterFailure = await ctx.host.readIdleSinceMs();

  await ctx.host.say('Still there?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();
  const afterOwner = await ctx.host.readIdleSinceMs();

  expect({ afterFailure, afterOwner, replies }).toStrictEqual({
    afterFailure: null,
    afterOwner: ctx.clock.now(),
    replies: ['Hello.', expect.stringContaining('could not answer'), 'Back again.'],
  });
});

test('it renews after a forget that follows a silent wake from the thread alone, with no wake in it', async () => {
  const ctx = await setupTest(
    [{ text: 'Noted.' }, { calls: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Sure.' }],
    { canEndSilently: true },
  );

  const secret = await ctx.host.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.host.runWorkers();
  await ctx.host.wake('clock-1', "It's 09:30.");
  await ctx.host.runWorkers();
  await ctx.host.forgetMessage(secret);
  await ctx.host.say('What else?');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  const renewal = ctx.readTexts(2)[0] ?? '';

  expect({
    replies,
    requests: ctx.requests.length,
    texts: ctx.readTexts(2),
    wakeInRenewal: renewal.includes("It's 09:30."),
    secretInRenewal: renewal.includes('QX7ZK'),
  }).toStrictEqual({
    replies: ['Noted.', 'Sure.'],
    requests: 3,
    texts: [expect.stringContaining('nixie cleared your transcript'), 'What else?'],
    wakeInRenewal: false,
    secretInRenewal: false,
  });
});

test('it sends nothing for a woken turn a forget cleared mid-request, and renews the next turn without the wake', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await setupTest(
    [
      { text: 'Hello.' },
      { calls: [{ name: 'turn_end_silently', input: {} }], gate: gate.promise },
      { text: 'Sure.' },
    ],
    { canEndSilently: true },
  );

  await ctx.host.say('Hi.');
  await ctx.host.runWorkers();
  await ctx.host.wake('clock-1', "It's 09:30.");

  ctx.host.advance();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const noteID = await ctx.host.writeNote('buy oats');

  await ctx.host.forgetNote(noteID);

  gate.resolve();

  await ctx.host.idle();
  await ctx.host.runWorkers();
  await ctx.host.say('Again.');
  await ctx.host.runWorkers();

  const replies = await ctx.readReplies();

  const texts = ctx.readTexts(2);

  expect({
    replies,
    requests: ctx.requests.length,
    texts,
    wakeInRenewal: texts[0]?.includes("It's 09:30."),
  }).toStrictEqual({
    replies: ['Hello.', 'Sure.'],
    requests: 3,
    texts: [expect.stringContaining('nixie cleared your transcript'), 'Again.'],
    wakeInRenewal: false,
  });
});
