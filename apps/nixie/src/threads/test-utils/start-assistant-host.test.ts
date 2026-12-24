import { expect, test } from 'bun:test';
import type { Changed, ModelRequest } from '@heynixie/agent';
import { toBroughtReach } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startAssistantHost } from './start-assistant-host.ts';
import type { AssistantHostOptions } from './start-assistant-host.ts';

async function setupTest(options: AssistantHostOptions = {}) {
  const host = await startAssistantHost(options);

  // The words of each message the user sees.
  const readTexts = async () => {
    const read = await host.read();

    const page = z.array(z.object({ text: z.string().optional() })).parse(read);

    return page.map((message) => message.text ?? null);
  };

  // Why each of the conversation's transcripts opened.
  const readOpenings = async () => {
    const read = await host.act('agent.transcript', { threadID: 'conversation' });

    const detail = z.object({ reason: z.string().optional() });
    const records = z.array(z.object({ kind: z.string(), detail })).parse(read);

    return records.flatMap((record) => (record.kind === 'opened' ? [record.detail.reason] : []));
  };

  const reached = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();

  return {
    ...host,
    readTexts,
    readOpenings,

    // Whether the task named Seeds sent the request.
    isSeeds: (request: ModelRequest) => request.system.startsWith('You are "Seeds"'),

    // Changes a prompt as the user, and returns the item that holds it.
    changePrompt: async (input: object) => {
      const changed = await host.attempt('instructions.change', { ...input, base: null });

      const item = changed.kind === 'done' ? changed.sources?.[0] : undefined;

      invariant(item?.type === 'instructions.prompt', 'the change kept no prompt');

      return item;
    },

    // Holds nixie at the point that calls it, until open.
    hold: () => {
      reached.resolve();

      return opened.promise;
    },
    waitForHold: () => reached.promise,
    open: opened.resolve,
  };
}

test('it keeps what the user wrote and what the assistant said', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Water them tonight.' });

  const messageID = await ctx.post({ text: 'The beans look dry.' });
  const answered = await ctx.read();

  expect(answered).toStrictEqual([
    {
      messageID,
      atMs: ctx.startMs,
      author: { kind: 'actor', actorID: 'user' },
      state: 'present',
      text: 'The beans look dry.',
    },
    {
      messageID: expect.any(String),
      atMs: ctx.startMs,
      author: { kind: 'sender', sender: 'assistant' },
      state: 'present',
      text: 'Water them tonight.',
    },
  ]);
});

test('it shows the model a message with its short ID, its device and the time since the last turn', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Water them tonight.' }, { text: 'Good.' });

  await ctx.post({ text: 'The beans look dry.' });
  await ctx.pass(3 * 3_600_000);

  const messageID = await ctx.post({ text: 'Done.' }, [
    { type: 'devices.session', id: 'kitchen tablet' },
  ]);

  const shortID = await ctx.readShortID({ type: 'threads.message', id: messageID });

  expect(ctx.readLastInput()).toBe(
    `<owner-message id="${String(shortID)}" from="your human" sent="Tue 2 Mar, 21:00, London" session="kitchen tablet" since-your-last-turn="3 h" since-owner-last-wrote="3 h">\nDone.\n</owner-message>`,
  );
});

test.each([
  {
    name: 'both times, in the zone it was written in',
    zone: 'Australia/Sydney',
    when: 'sent="typed 04:50, sent Wed 3 Mar, 05:00, Sydney"',
  },
  {
    name: "both times in the user's zone for a zone nobody knows",
    zone: 'Mars/Base',
    when: 'sent="typed 17:50, sent Tue 2 Mar, 18:00, London"',
  },
  {
    name: "both times in the user's zone with no zone",
    zone: undefined,
    when: 'sent="typed 17:50, sent Tue 2 Mar, 18:00, London"',
  },
])('it shows the model $name for a message that came late', async (row) => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  await ctx.post({
    text: 'The gate is open.',
    writtenAtMs: ctx.startMs - 10 * 60_000,
    ...(row.zone === undefined ? {} : { zone: row.zone }),
  });

  expect(ctx.readLastInput()).toContain(row.when);
});

test('it shows the model each trigger that its thread may wait for in the field that takes one', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  await ctx.post({ text: 'Water the ferns at noon.' });

  const create = ctx.requests[0]?.tools.find((tool) => tool.name === 'tasks_create');
  const when = z.object({ when: z.unknown() }).parse(create?.inputSchema['properties']).when;

  expect(JSON.stringify(when).match(/"const":"[^"]+"/gu)).toStrictEqual([
    '"const":"conversation.quiet"',
    '"const":"time.at"',
    '"const":"time.repeats"',
  ]);
});

test('it hands the model a message sent during a turn in the same turn', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'beans' } }], gate: gate.promise },
    { text: 'Beans and peas, then.' },
  );

  await ctx.post({ text: 'Plant beans.' });
  await ctx.post({ text: 'And peas.' });

  gate.resolve();

  await ctx.settle();

  expect({ input: ctx.readLastInput(), texts: await ctx.readTexts() }).toStrictEqual({
    input: expect.stringContaining('And peas.'),
    texts: ['Plant beans.', 'And peas.', 'Beans and peas, then.'],
  });
});

test('it forgets a message, and tells the model which one by its short ID', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Hello.' });

  const messageID = await ctx.post({ text: 'The spare key is under the fern.' });
  const shortID = await ctx.readShortID({ type: 'threads.message', id: messageID });
  const forgotten = await ctx.act('conversation.forget', { messageID });

  const turns = ctx.requests.length;

  await ctx.post({ text: 'Hi.' });

  const request = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    forgotten,
    turns,
    isGone: !request.includes('fern'),
    news: request.includes(`Your human forgot message ${String(shortID)}`),
    texts: await ctx.readTexts(),
  }).toStrictEqual({
    forgotten: { kind: 'forgotten', sources: [] },
    turns: 1,
    isGone: true,
    news: true,
    texts: [null, 'Noted.', 'Hi.', 'Hello.'],
  });
});

test.each(['afterMessageID', 'beforeMessageID'])(
  'it answers a read from an ID in %s that the conversation does not hold with an empty page',
  async (cursor) => {
    const ctx = await setupTest();

    ctx.script({ text: 'Hello.' });

    await ctx.post({ text: 'Hi.' });

    const page = await ctx.read({ [cursor]: 'gone' });

    expect(page).toStrictEqual([]);
  },
);

test('it answers a second forget of a message as already forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  const messageID = await ctx.post({ text: 'Forget this one.' });

  await ctx.act('conversation.forget', { messageID });

  const answered = await ctx.attempt('conversation.forget', { messageID });

  expect(answered).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'already-forgotten' },
    sentence: 'The message is forgotten already.',
  });
});

test('it goes on from a summary once the transcript is too long, with every message still on the record', async () => {
  const ctx = await setupTest();

  ctx.model.contextWindow = 1000;

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
    { text: 'We said hello.' },
    { text: 'Still here.' },
  );

  await ctx.post({ text: 'Hi.' });
  await ctx.post({ text: 'Still there?' });

  expect({
    isSummarised: JSON.stringify(ctx.requests.at(-1)?.messages).includes('We said hello.'),
    texts: await ctx.readTexts(),
  }).toStrictEqual({
    isSummarised: true,
    texts: ['Hi.', 'Hello.', 'Still there?', 'Still here.'],
  });
});

test('it tells the user why a turn failed, and never as words of the assistant', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'billing', detail: 'HTTP 402' } }, { text: 'Here now.' });

  await ctx.post({ text: 'Are you there?' });

  const page = await ctx.read();

  await ctx.post({ text: 'And now?' });

  expect({
    page,
    isTold: JSON.stringify(ctx.requests.at(-1)?.messages).includes('could not answer'),
  }).toStrictEqual({
    page: [
      expect.objectContaining({ text: 'Are you there?' }),
      {
        messageID: expect.any(String),
        atMs: ctx.startMs,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'present',
        text: 'nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account, then write again.',
      },
    ],
    isTold: false,
  });
});

test('it tries again after a failed turn once the user presses Retry, and adds no message', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'billing', detail: 'HTTP 402' } }, { text: 'Here now.' });

  await ctx.post({ text: 'Are you there?' });
  await ctx.act('conversation.retry', {});

  const asked = ctx.requests
    .at(-1)
    ?.messages.flatMap((message) => (message.role === 'user' ? [message.text] : []));

  expect({ asked: asked?.join('\n'), texts: await ctx.readTexts() }).toStrictEqual({
    asked: expect.stringMatching(
      /Are you there\?[\s\S]*<system-message type="retry"[^>]*>\nYour human asked you to try again\n<\/system-message/u,
    ),
    texts: ['Are you there?', expect.stringContaining('could not answer'), 'Here now.'],
  });
});

test('it tries at once when the user presses Retry while a turn waits for its model', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'Here now.' });

  await ctx.post({ text: 'Are you there?' });

  const waiting = await ctx.readTexts();

  await ctx.act('conversation.retry', {});

  expect({ waiting, texts: await ctx.readTexts() }).toStrictEqual({
    waiting: ['Are you there?'],
    texts: ['Are you there?', 'Here now.'],
  });
});

test('it sends the model nothing from before a fresh start, and keeps every old message to read', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Beans, noted.' },
    { toolUses: [{ name: 'log_read', input: { query: 'shed' } }] },
    { text: 'They are in the shed.' },
  );

  await ctx.post({ text: 'The beans are in the shed.' });
  await ctx.act('conversation.start-fresh', {});
  await ctx.post({ text: 'Hi.' });

  const first = JSON.stringify(ctx.requests[1]?.messages);

  expect({
    held: ['beans', 'Beans', 'shed'].filter((word) => first.includes(word)),
    input: first.includes('Hi.'),
    found: ctx.requests[2]?.messages.at(-1),
    page: await ctx.read(),
  }).toStrictEqual({
    held: [],
    input: true,
    found: expect.objectContaining({
      role: 'result',
      isError: false,
      text: expect.stringContaining('The beans are in the shed.'),
    }),
    page: [
      expect.objectContaining({ text: 'The beans are in the shed.' }),
      expect.objectContaining({ text: 'Beans, noted.' }),
      {
        messageID: expect.any(String),
        atMs: ctx.startMs,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'fresh-start',
      },
      expect.objectContaining({ text: 'Hi.' }),
      expect.objectContaining({ text: 'They are in the shed.' }),
    ],
  });
});

test('it shows the user and the model a reminder that came through a pause of nixie', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Time to water.' });

  await ctx.act('kernel.pause', {});
  await ctx.remind('water the beans');

  const paused = ctx.requests.length;

  await ctx.act('kernel.resume', {});
  await ctx.settle();

  expect({ paused, input: ctx.readLastInput(), texts: await ctx.readTexts() }).toStrictEqual({
    paused: 0,
    input: expect.stringMatching(/<system-message[^>]*reminder[\s\S]*water the beans/u),
    texts: [expect.stringContaining('water the beans'), 'Time to water.'],
  });
});

test('it starts no turn in a pause of nixie for a reminder that came while the model answered the user', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'In March.', gate: gate.promise }, { text: 'Time to water.' });

  await ctx.act('kernel.pause', {});
  await ctx.post({ text: 'When do I sow beans?' });
  await ctx.remind('water the beans');

  gate.resolve();

  await ctx.settle();

  const paused = ctx.requests.length;

  await ctx.act('kernel.resume', {});
  await ctx.settle();

  expect({ paused, resumed: ctx.requests.length }).toStrictEqual({ paused: 1, resumed: 2 });
});

test('it tries a turn of the user again in a pause of nixie, while a reminder that comes later waits', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'In March.' });

  await ctx.act('kernel.pause', {});
  await ctx.post({ text: 'When do I sow beans?' });

  const failed = ctx.requests.length;

  await ctx.pass(3_600_000);
  await ctx.remind('water the beans');

  expect({ failed, tried: ctx.requests.length, texts: await ctx.readTexts() }).toStrictEqual({
    failed: 1,
    tried: 2,
    texts: ['When do I sow beans?', 'In March.', expect.stringContaining('water the beans')],
  });
});

test('it goes on, and says so, when nixie can not word a message', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.remind('water the beans', ctx.startMs, Number.MAX_SAFE_INTEGER);
  await ctx.post({ text: 'Hi.' });

  const texts = await ctx.readTexts();

  expect(texts).toStrictEqual(['nixie could not show this message.', 'Hello.', 'Hi.']);
});

test('it holds the conversation for 3 steps while a read of a message fails, and no longer', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('beans.png');

  ctx.script({ text: 'What was in it?' }, { text: 'Good morning.' });

  ctx.fileReads.isBroken = true;

  await ctx.post({ text: 'Look at this.', files: [file] });
  await ctx.pass(60_000);

  const held = { failed: ctx.fileReads.failed, requests: ctx.requests.length };

  await ctx.pass(60_000);

  const first = ctx.readLastInput();

  await ctx.post({ text: 'Good morning.' });

  expect({
    held,
    first,
    failed: ctx.fileReads.failed,
    next: ctx.readLastInput(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    held: { failed: 2, requests: 0 },
    first: expect.stringContaining('nixie could not show this message.'),
    failed: 3,
    next: expect.stringContaining('Good morning.'),
    requests: 2,
  });
});

test('it shows a file of a message to the user, the model and a read of the record', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('beans.png');

  ctx.script({ toolUses: [{ name: 'log_read', input: {} }] }, { text: 'Nice beans.' });

  await ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.settle();

  const shortID = await ctx.readShortID({ type: 'files.file', id: file });

  const shownID = String(shortID);
  const result = ctx.requests.at(-1)?.messages.at(-1);
  const [message] = ctx.requests[0]?.messages.slice(-1) ?? [];

  expect({
    page: await ctx.read({ limit: 1 }),
    message,
    result,
  }).toStrictEqual({
    page: [expect.objectContaining({ text: 'Look.', files: [file] })],
    message: {
      role: 'user',
      text: expect.stringMatching(
        new RegExp(
          `\\nLook\\.\\n<dropped-image id="[0-9a-f]{12}-1" n="1" file="${shownID}"/>\\n`,
          'u',
        ),
      ),
      pictures: [
        {
          marker: expect.stringContaining(`file="${shownID}"`),
          mediaType: 'image/png',
          data: expect.stringMatching(/^iVBORw0KGgo/u),
        },
      ],
    },
    result: expect.objectContaining({
      isError: false,
      text: expect.stringContaining(shownID),
    }),
  });
});

test('it brings the conversation a result that waited for the user, with a file it can open', async () => {
  const ctx = await setupTest({ asks: ['shed.order'] });

  ctx.script(
    { toolUses: [{ name: 'shed_order', input: { subject: 'beans' } }] },
    { text: 'I asked you.' },
    { text: 'Here it is.' },
  );

  await ctx.post({ text: 'Paint the beans.' });
  await ctx.answer('approve');

  expect(ctx.readLastInput()).toMatch(
    /^<system-message type="outcome"[^>]*>\nAn action settled: \{"actionID":"act_\w+","tool":"shed_order","status":"done"\}\nApproved by your human, Tue 2 Mar, 18:00, London\.\n\{"picture":\{"file":"fle_/u,
  );
});

test('it cuts a request that carries a picture as soon as the user forgets the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('beans.png');

  ctx.script({ text: 'Broad beans.', gate: new Promise(() => {}) }, { text: 'It is gone.' });

  await ctx.post({ text: 'What is this?', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('It is gone.');
  });

  expect({
    texts: await ctx.readTexts(),
    carried: ctx.requests.map((request) =>
      JSON.stringify(request.messages).includes('iVBORw0KGgo'),
    ),
  }).toStrictEqual({ texts: ['What is this?', 'It is gone.'], carried: [true, false] });
});

test('it takes the name of a forgotten file out of a result that listed its message', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('orchid-bed.png');

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'A photo of a bed.' },
    { text: 'Hello.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.settle();
  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await ctx.post({ text: 'Hi.' });

  expect({
    named: ctx.requests.map((request) => JSON.stringify(request.messages).includes('orchid-bed')),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ named: [false, true, false], kinds: [] });
});

test('it takes the name of a forgotten file out of a result that came once the user allowed the call', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'I asked you.' },
    { text: 'A photo of a bed.' },
    { text: 'Hello.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });
  await ctx.answer('approve');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  await ctx.settle();
  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await ctx.post({ text: 'Hi.' });

  expect({
    named: ctx.requests.map((request) => JSON.stringify(request.messages).includes('orchid-bed')),
    last: ctx.requests
      .at(-1)
      ?.messages.some((message) => JSON.stringify(message).includes('Look.')),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ named: [false, false, true, false], last: true, kinds: [] });
});

test('it takes the name of a forgotten file out of a transcript that was rebuilt with it', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'I asked you.' },
    { text: 'A photo of a bed.' },
    { text: 'Noted.' },
    { text: 'Rebuilt.' },
    { text: 'Hello.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });
  await ctx.answer('approve');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  await ctx.settle();

  const later = await ctx.post({ text: 'The gate is open.' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  await ctx.settle();
  await ctx.act('kernel.forget', { subject: { type: 'threads.message', id: later } });
  await ctx.post({ text: 'And now?' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(5);
  });

  await ctx.settle();
  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await ctx.post({ text: 'Hi.' });

  expect({
    named: ctx.requests.map((request) => JSON.stringify(request.messages).includes('orchid-bed')),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ named: [false, false, true, true, true, false], kinds: [] });
});

test('it opens a turn on a late result with no name of a file that is forgotten before the turn keeps it', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');
  const other = await ctx.upload('beans.png');

  const thinking = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'I asked you.', gate: thinking.promise },
    { text: 'Two photos.' },
  );

  const posted = ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const answered = ctx.answer('approve');
  const postedToo = ctx.post({ text: 'And this.', files: [other] });

  await waitFor(async () => {
    const texts = await ctx.readTexts();
    const questions = await ctx.readQuestions();

    expect({ texts, questions }).toStrictEqual({
      texts: ['Look.', 'And this.'],
      questions: [],
    });
  });

  // The step has read both new messages, and has yet to keep them.
  ctx.fileReads.picturing = () => {
    delete ctx.fileReads.picturing;

    return ctx.hold();
  };

  thinking.resolve();

  await ctx.waitForHold();

  const forgotten = ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  await waitFor(async () => {
    const kinds = await ctx.readKindsHolding('orchid-bed');

    expect(kinds).toBeEmpty();
  });

  ctx.open();

  await Promise.all([posted, answered, postedToo, forgotten]);
  await ctx.settle();

  const last = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    count: ctx.requests.length,
    hasResult: last.includes('An action settled'),
    isNamed: last.includes('orchid-bed'),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ count: 3, hasResult: true, isNamed: false, kinds: [] });
});

test('it adds a late result to an open turn with no name of a file that is forgotten before the turn keeps it', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');
  const other = await ctx.upload('beans.png');

  const thinking = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { toolUses: [{ name: 'time_now', input: {} }], gate: thinking.promise },
    { text: 'Two photos.' },
  );

  const posted = ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const answered = ctx.answer('approve');
  const postedToo = ctx.post({ text: 'And this.', files: [other] });

  await waitFor(async () => {
    const texts = await ctx.readTexts();
    const questions = await ctx.readQuestions();

    expect({ texts, questions }).toStrictEqual({
      texts: ['Look.', 'And this.'],
      questions: [],
    });
  });

  // The step has read both new messages, and has yet to keep them.
  ctx.fileReads.picturing = () => {
    delete ctx.fileReads.picturing;

    return ctx.hold();
  };

  thinking.resolve();

  await ctx.waitForHold();

  const forgotten = ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  await waitFor(async () => {
    const kinds = await ctx.readKindsHolding('orchid-bed');

    expect(kinds).toBeEmpty();
  });

  ctx.open();

  await Promise.all([posted, answered, postedToo, forgotten]);
  await ctx.settle();

  const last = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    count: ctx.requests.length,
    hasResult: last.includes('An action settled'),
    isNamed: last.includes('orchid-bed'),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ count: 3, hasResult: true, isNamed: false, kinds: [] });
});

test('it tells an open turn again of a late result whose file the user forgets, with no name of the file', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');

  const thinking = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { toolUses: [{ name: 'time_now', input: {} }], gate: thinking.promise },
    { text: 'An orchid.', gate: new Promise(() => {}) },
    { text: 'It is gone.' },
  );

  const posted = ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  const answered = ctx.answer('approve');

  await waitFor(async () => {
    const questions = await ctx.readQuestions();

    expect(questions).toBeEmpty();
  });

  thinking.resolve();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await Promise.all([posted, answered]);
  await ctx.settle();

  expect(
    ctx.requests.slice(2).map((request) => {
      const text = JSON.stringify(request.messages);

      return {
        hasResult: text.includes('An action settled'),
        isNamed: text.includes('orchid-bed'),
      };
    }),
  ).toStrictEqual([
    { hasResult: true, isNamed: true },
    { hasResult: true, isNamed: false },
  ]);
});

test('it tells an open turn again of a late result that an earlier rebuild left behind, once', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');

  const thinking = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Noted.' },
    { toolUses: [{ name: 'log_read', input: {} }] },
    { toolUses: [{ name: 'time_now', input: {} }], gate: thinking.promise },
    { text: 'An orchid.', gate: new Promise(() => {}) },
    { text: 'Still an orchid.', gate: new Promise(() => {}) },
    { text: 'It is gone.' },
    { text: 'Hello.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });

  const posted = ctx.post({ text: 'What did I send?' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const late = ctx.answer('approve');

  await waitFor(async () => {
    const questions = await ctx.readQuestions();

    expect(questions).toBeEmpty();
  });

  const extra = ctx.post({ text: 'The gate is open.' });

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('The gate is open.');
  });

  thinking.resolve();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const page = await ctx.read();

  const extraID = z
    .array(z.object({ messageID: z.string(), text: z.string().optional() }))
    .parse(page)
    .find((message) => message.text === 'The gate is open.')?.messageID;

  const rebuilding = ctx.act('kernel.forget', {
    subject: { type: 'threads.message', id: extraID },
  });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(5);
  });

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await Promise.all([posted, late, extra, rebuilding]);
  await ctx.post({ text: 'Hi.' });

  expect({
    requests: ctx.requests.slice(3).map((request) => {
      const text = JSON.stringify(request.messages);

      return {
        results: text.split('An action settled').length - 1,
        isNamed: text.includes('orchid-bed'),
        isInOrder: text.indexOf('What did I send?') < text.indexOf('An action settled'),
      };
    }),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({
    requests: [
      { results: 1, isNamed: true, isInOrder: true },
      { results: 1, isNamed: true, isInOrder: true },
      { results: 1, isNamed: false, isInOrder: true },
      { results: 1, isNamed: false, isInOrder: true },
    ],
    kinds: [],
  });
});

test('it rebuilds a transcript with no name of a file that is forgotten as the step reads it back', async () => {
  const ctx = await setupTest({ asks: ['threads.read'] });
  const file = await ctx.upload('orchid-bed.png');

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'I asked you.' },
    { text: 'A photo of a bed.' },
    { text: 'Noted.' },
    { text: 'Rebuilt.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });
  await ctx.answer('approve');

  const later = await ctx.post({ text: 'The gate is open.' });

  await ctx.act('kernel.forget', { subject: { type: 'threads.message', id: later } });

  // The step words the message with the file first, then the result that names it.
  ctx.fileReads.reading = () => {
    ctx.fileReads.reading = () => {
      delete ctx.fileReads.reading;

      return ctx.hold();
    };

    return Promise.resolve();
  };

  const posted = ctx.post({ text: 'And now?' });

  await ctx.waitForHold();

  // The result is read in a transaction, so the forget waits for it and commits just after.
  const forgotten = ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  ctx.open();

  await Promise.all([posted, forgotten]);
  await ctx.settle();

  const rebuilt = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    count: ctx.requests.length,
    hasResult: rebuilt.includes('log_read'),
    isNamed: rebuilt.includes('orchid-bed'),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ count: 5, hasResult: true, isNamed: false, kinds: [] });
});

test('it cuts a request that carries a result as soon as the user forgets a file that the result names', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('orchid-bed.png');

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'An orchid.', gate: new Promise(() => {}) },
    { text: 'It is gone.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('It is gone.');
  });

  expect({
    texts: await ctx.readTexts(),
    named: ctx.requests.map((request) => JSON.stringify(request.messages).includes('orchid-bed')),
  }).toStrictEqual({ texts: ['Look.', 'It is gone.'], named: [false, true, false] });
});

test('it keeps no name of a forgotten file from what the user listed and opened', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('orchid-bed.png');

  ctx.script({ text: 'A bed.' });

  await ctx.post({ text: 'Look.', files: [file] });
  await ctx.act('files.list', { limit: 10 });
  await ctx.act('files.open', { file });
  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });

  const kinds = await ctx.readKindsHolding('orchid-bed');

  expect(kinds).toStrictEqual([]);
});

test('it takes the name of a forgotten file out of a result that read an earlier result back', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('orchid-bed.png');

  ctx.columns.set('conversation', ['agent.read-results', 'threads.read', 'conversation.quiet']);

  ctx.script(
    { toolUses: [{ name: 'log_read', input: {} }] },
    { text: 'A photo of a bed.' },
    { toolUses: [{ name: 'results_read', input: { limit: 1 } }] },
    { text: 'I listed your photo.' },
    { text: 'Hello.' },
  );

  await ctx.post({ text: 'Look.', files: [file] });
  await ctx.settle();
  await ctx.post({ text: 'What did you find before?' });
  await ctx.settle();

  const readBack = JSON.stringify(ctx.requests.at(-1)?.messages.at(-1));

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await ctx.post({ text: 'Hi.' });
  await ctx.settle();

  expect({
    isReadBack: readBack.includes('results_read') && readBack.includes('orchid-bed'),
    isSentLater: JSON.stringify(ctx.requests.at(-1)?.messages).includes('orchid-bed'),
    kinds: await ctx.readKindsHolding('orchid-bed'),
  }).toStrictEqual({ isReadBack: true, isSentLater: false, kinds: [] });
});

test('it answers a photo that comes with no words', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('beans.png');

  ctx.script({ text: 'Beans.' });

  await ctx.post({ text: '', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  expect(ctx.requests[0]?.messages.at(-1)).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /^<owner-message [^>]+>\n<dropped-image id="[0-9a-f]{12}-1" n="1" file="fle_\w{4}"\/>\n<\/owner-message>$/u,
    ),
    pictures: [
      {
        marker: expect.stringMatching(/^<dropped-image /u),
        mediaType: 'image/png',
        data: expect.stringMatching(/^iVBORw0KGgo/u),
      },
    ],
  });
});

test('it marks the parts of a passed on message that were pasted', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  await ctx.relay('The label says: water weekly', [{ start: 16, end: 28, source: 'pasted' }]);

  expect(ctx.readLastInput()).toMatch(
    /\nThe label says: <pasted id="(?<id>[0-9a-f]{12})">water weekly<\/pasted id="\k<id>">\n/u,
  );
});

test('it looks at one part of a picture again, and forgets the look with the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.upload('beans.png');

  const region = { left: 0.5, top: 0, width: 0.5, height: 1 };

  ctx.script({ text: 'Beans.' });

  await ctx.post({ text: 'Look.', files: [file] });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.settle();

  const read = await ctx.readShortID({ type: 'files.file', id: file });

  const shortID = String(read);

  ctx.script(
    { toolUses: [{ name: 'files_look', input: { file: shortID, region } }] },
    { text: 'A leaf.' },
    { text: 'It is gone.' },
  );

  await ctx.post({ text: 'What is on the right?' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  await ctx.settle();

  const looked = ctx.requests.at(-1)?.messages.at(-1);

  await ctx.act('kernel.forget', { subject: { type: 'files.file', id: file } });
  await ctx.post({ text: 'And now?' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(4);
  });

  const last = ctx.requests.at(-1)?.messages ?? [];

  expect({ looked, last: last.filter((message) => 'pictures' in message) }).toStrictEqual({
    looked: {
      role: 'result',
      toolUseID: expect.any(String),
      name: 'files_look',
      isError: false,
      text: expect.stringContaining(shortID),
      pictures: [{ mediaType: 'image/png', data: expect.stringMatching(/^iVBORw0KGgo/u) }],
    },
    last: [],
  });
});

test('it finds a message by its words, from the user and not from a feature', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Water them.' });

  const messageID = await ctx.post({ text: 'The beans look dry.' });

  await ctx.remind('beans need water');

  const answered = await ctx.act('threads.read', { thread: 'conversation', query: 'beans' });

  expect(answered).toStrictEqual({
    entries: [
      { messageID, who: 'user', atMs: ctx.startMs, text: 'The beans look dry.', isCut: false },
    ],
    next: null,
  });
});

test('it tells the model once how long nixie was off while a reminder waited', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Water them now.' }, { text: 'Yes.' });

  await ctx.post({ text: 'Hi.' });
  await ctx.sleep(2 * 3_600_000);
  await ctx.remind('water the beans', ctx.startMs + 3_600_000);
  await ctx.post({ text: 'Sure?' });

  const counts = ctx.requests.map(
    (request) =>
      JSON.stringify(request.messages).split('You were held from 18:00 to 20:00 (2 h).').length - 1,
  );

  expect(counts).toStrictEqual([0, 1, 1]);
});

test('it says nothing of a time nixie was off when nothing waited', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.sleep(2 * 3_600_000);
  await ctx.post({ text: 'Hi.' });

  expect(JSON.stringify(ctx.requests[0]?.messages)).not.toContain('You were held');
});

test('it fires once the conversation is quiet inside the window, counted from what the user wrote', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Good night.' }, { text: 'Remember the beans.' });

  await ctx.act('chores.create', {
    brief: 'tidy up',
    when: { on: 'conversation.quiet', match: { from: '01:00', to: '05:00', quietMinutes: 30 } },
  });

  await ctx.pass(6 * 3_600_000 + 50 * 60_000);
  await ctx.post({ text: 'Still up.' });
  await ctx.pass(20 * 60_000);
  await ctx.remind('water the beans');
  await ctx.pass(9 * 60_000);

  const before = await ctx.readChores();

  await ctx.pass(60_000);

  const after = await ctx.readChores();

  await ctx.pass(3 * 3_600_000);

  const heard = [
    [
      'tidy up',
      `conversation.wentQuiet {"lastMessageAtMs":${String(Date.parse('2027-03-03T00:50:00Z'))}}`,
    ],
  ];

  expect({ before, after, later: await ctx.readChores() }).toStrictEqual({
    before: [],
    after: heard,
    later: heard,
  });
});

test('it never fires on a night the user keeps writing, and fires on the next', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Hello.' });

  await ctx.act('chores.create', {
    brief: 'tidy up',
    when: { on: 'conversation.quiet', match: { from: '01:00', to: '02:00', quietMinutes: 45 } },
  });

  await ctx.pass(6 * 3_600_000 + 50 * 60_000);
  await ctx.post({ text: 'Still up.' });
  await ctx.pass(40 * 60_000);
  await ctx.post({ text: 'And still.' });
  await ctx.pass(12 * 3_600_000);

  const first = await ctx.readChores();

  await ctx.pass(12 * 3_600_000);

  const second = await ctx.readChores();

  expect({ first: first.length, second: second.length }).toStrictEqual({
    first: 0,
    second: 1,
  });
});

test('it takes the result of a tool out of the transcript a year on', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'time_now', input: {} }] },
    { text: 'It is six.' },
    { text: 'Still here.' },
  );

  await ctx.post({ text: 'What time is it?' });

  const [before] = ctx.requests.at(-1)?.messages.filter((one) => one.role === 'result') ?? [];

  await ctx.pass(366 * 86_400_000);
  await ctx.post({ text: 'Hello again.' });

  const after = ctx.requests.at(-1)?.messages;

  const openings = await ctx.readOpenings();

  expect({ before, after, openings }).toStrictEqual({
    before: expect.objectContaining({ text: expect.stringContaining('2027-03-02') }),
    after: [
      {
        role: 'user',
        text: expect.stringMatching(
          /These are the recent messages(?<asked>[\s\S]*What time is it\?)[\s\S]*It is six\./u,
        ),
      },
      { role: 'user', text: expect.stringContaining('Hello again.') },
    ],
    openings: ['first', 'expiry'],
  });
});

test.each([
  { end: 'a year on', forgets: [], waitMs: 366 * 86_400_000, holds: ['yard.fetched'] },
  { end: 'once what it shows is forgotten', forgets: ['ferns'], waitMs: 0, holds: [] },
])(
  'it takes a late result out of the transcript $end, from a copy that a rebuild made too',
  async (row) => {
    const ctx = await setupTest({ asks: ['yard.fetch'] });

    ctx.columns.set('conversation', ['yard.fetch']);

    ctx.script(
      { toolUses: [{ name: 'yard_fetch', input: { page: 'ferns' } }] },
      { text: 'Asked.' },
      { text: 'Fetched.' },
      { text: 'Noted.' },
      { text: 'Still here.' },
    );

    const messageID = await ctx.post({ text: 'Fetch the page.' });

    await ctx.answer('approve');
    await ctx.act('conversation.forget', { messageID });
    await ctx.post({ text: 'Next.' });

    const before = JSON.stringify(ctx.requests.at(-1)?.messages);

    await Promise.all(row.forgets.map((page) => ctx.act('yard.forget', { page })));
    await ctx.pass(row.waitMs);
    await ctx.post({ text: 'Hello again.' });

    const after = JSON.stringify(ctx.requests.at(-1)?.messages);

    const holds = await ctx.readKindsHolding('the page ferns');

    expect({
      before: before.includes('the page ferns'),
      after: after.includes('the page ferns'),
      holds,
    }).toStrictEqual({ before: true, after: false, holds: [...row.holds] });
  },
);

test('it wakes the conversation for what its model waits for, and offers the model the same three tools a task has', async () => {
  const ctx = await setupTest();

  const atMs = ctx.startMs + 3_600_000;

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.at', match: { at: '2027-03-02T19:00' } } },
        },
      ],
    },
    { text: 'I will look then.' },
    { text: 'It is seven.' },
  );

  await ctx.post({ text: 'Look at the oven at seven.' });
  await ctx.act('tasks.create', { name: 'Ferns', brief: 'Count the ferns.' });

  const tools = ctx.requests.map((request) =>
    request.tools.map((tool) => tool.name).filter((name) => name.includes('wait')),
  );

  await ctx.pass(atMs - ctx.startMs);

  expect({
    tools: new Set(tools.map((names) => names.join(' '))),
    last: ctx.readLastInput(),
  }).toStrictEqual({
    tools: new Set(['threads_list_waits threads_stop_wait threads_wait']),
    last: expect.stringContaining('19:00'),
  });
});

test('it wakes the conversation for a time before the end of its wait that comes after that end', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: {
            when: {
              on: 'time.repeats',
              match: { schedule: { repeat: { frequency: 'daily', at: ['19:00'] } } },
            },
            until: '2027-03-02T19:30',
          },
        },
      ],
    },
    { text: 'I will look then.' },
    { text: 'It is past seven.' },
  );

  await ctx.post({ text: 'Look at the oven at seven.' });

  // Nothing ran at seven, as when nixie is off, so the time comes at eight.
  await ctx.pass(7_200_000);

  expect({ requests: ctx.requests.length, last: ctx.readLastInput() }).toStrictEqual({
    requests: 3,
    last: expect.stringContaining('2027-03-02T19:00:00+00:00'),
  });
});

test.each([
  ['a daily repeat with no time', { frequency: 'daily' }, 'add repeat.at, such as 09:00.'],
  [
    'a weekly repeat with no day',
    { frequency: 'weekly', at: ['19:00'] },
    'add repeat.starts, such as 2026-11-23.',
  ],
])('it tells the model how to put right %s', async (_title, repeat, words) => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.repeats', match: { schedule: { repeat } } } },
        },
      ],
    },
    { text: 'I need one more thing.' },
  );

  await ctx.post({ text: 'Look at the oven at seven.' });

  const result = ctx.requests.at(-1)?.messages.at(-1);

  expect(result).toMatchObject({
    role: 'result',
    isError: true,
    text: expect.stringContaining(words),
  });
});

test('it gives a thread none of the three tools while the table has no row of them for it', async () => {
  const ctx = await setupTest();

  ctx.columns.set('conversation', ['time.now', 'time.at']);
  ctx.script({ text: 'Hello.' });

  await ctx.post({ text: 'Hello.' });

  const names = ctx.requests[0]?.tools.map((tool) => tool.name);

  expect(names).toStrictEqual(['time_now', 'turn_end_silently']);
});

test('it tells the model by the short ID that its wait missed the one thing it waited for', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.at', match: { at: '2027-03-02T19:00' } } },
        },
      ],
    },
    { text: 'I will look then.' },
    { text: 'I missed it.' },
  );

  await ctx.post({ text: 'Look at the oven at seven.' });

  ctx.columns.set('conversation', ['threads.wait']);

  await ctx.pass(3_600_000);

  const last = ctx.readLastInput();

  expect(last).toMatch(/Your wait wai_\w+ for time\.at is in trouble, because the one thing/u);
});

test('it lists a wait that missed the one thing it waited for as one that can fire no more', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.at', match: { at: '2027-03-02T19:00' } } },
        },
      ],
    },
    { text: 'I will look then.' },
    { text: 'I missed it.' },
  );

  const allowed = ctx.columns.get('conversation') ?? [];

  await ctx.post({ text: 'Look at the oven at seven.' });

  ctx.columns.set('conversation', ['threads.wait']);

  await ctx.pass(3_600_000);

  ctx.columns.set('conversation', allowed);

  const waits = await ctx.act('threads.list-waits', {});

  expect(waits).toMatchObject([{ canFire: false, broken: 'missed' }]);
});

test('it closes the card that would stop a wait once the wait has fired', async () => {
  const ctx = await setupTest({ asks: ['threads.stop-wait'] });

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.at', match: { at: '2027-03-02T19:00' } } },
        },
      ],
    },
    { text: 'I will look then.' },
    { text: 'It is seven.' },
  );

  await ctx.post({ text: 'Look at the oven at seven.' });

  const listed = await ctx.act('threads.list-waits', {});

  const [wait] = z.array(z.object({ waitID: z.string() })).parse(listed);

  const held = await ctx.attempt('threads.stop-wait', { wait: wait?.waitID });

  await ctx.pass(3_600_000);

  const open = await ctx.readQuestions();
  const again = await ctx.attempt('threads.stop-wait', { wait: wait?.waitID });

  expect({ held: held.kind, open, again: again.kind }).toStrictEqual({
    held: 'asked',
    open: [],
    again: 'refused',
  });
});

test('it keeps the waits of an ongoing task on a repeat after its first run ends, and still starts it each day', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        {
          name: 'threads_wait',
          input: { when: { on: 'time.at', match: { at: '2027-03-06T12:00' } } },
        },
      ],
    },
    { text: 'Watered.' },
    { text: 'Good.' },
    { text: 'Watered again.' },
    { text: 'Good.' },
  );

  await ctx.act('tasks.create', {
    name: 'Ferns',
    brief: 'Water the ferns.',
    ongoing: true,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    },
  });

  await ctx.pass(15.5 * 3_600_000);

  const first = await ctx.act('threads.list-waits', {});

  await ctx.pass(24 * 3_600_000);

  const second = await ctx.act('threads.list-waits', {});

  expect({ first, second, requests: ctx.requests.length }).toStrictEqual({
    first: [expect.objectContaining({ on: 'time.at', canFire: true })],
    second: [expect.objectContaining({ on: 'time.at', canFire: true })],
    requests: 5,
  });
});

test('it still calls a tool that a search loaded once two compactions have passed', async () => {
  const ctx = await setupTest({ startsLoaded: ['time.now'] });

  ctx.model.contextWindow = 1000;

  const full = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };
  const paint = { name: 'shed_paint', input: { subject: 'beans' } };

  ctx.script(
    { toolUses: [{ name: 'tool_search', input: { query: 'paint the shed' } }] },
    { toolUses: [paint] },
    { text: 'The shed is painted.', usage: full },
    { text: 'First summary: the shed is painted.' },
    { text: 'It is dry now.', usage: full },
    { text: 'Second summary: the paint is dry.' },
    { toolUses: [paint] },
    { text: 'It has a second coat.' },
  );

  await ctx.post({ text: 'Paint the shed.' });
  await ctx.settle();
  await ctx.post({ text: 'Is it dry?' });
  await ctx.settle();
  await ctx.post({ text: 'Give it another coat.' });
  await ctx.settle();

  const results = ctx.requests.flatMap((request) => {
    const last = request.messages.at(-1);

    return last?.role === 'result' ? [{ name: last.name, isError: last.isError }] : [];
  });

  const openings = await ctx.readOpenings();

  expect({ results, openings }).toStrictEqual({
    results: [
      { name: 'tool_search', isError: false },
      { name: 'shed_paint', isError: false },
      { name: 'shed_paint', isError: false },
    ],
    openings: ['first', 'compaction', 'compaction'],
  });
});

test('it finds the tool that reads back earlier results with a search, and uses it', async () => {
  const ctx = await setupTest({ startsLoaded: ['shed.paint', 'threads.read', 'time.now'] });

  ctx.columns.set('conversation', [
    'agent.read-results',
    'shed.paint',
    'threads.read',
    'time.now',
    'conversation.quiet',
  ]);

  ctx.script(
    { toolUses: [{ name: 'shed_paint', input: { subject: 'beans' } }] },
    { text: 'The shed is painted.' },
    { toolUses: [{ name: 'tool_search', input: { query: 'read earlier tool results' } }] },
    { toolUses: [{ name: 'results_read', input: { limit: 1 } }] },
    { text: 'You painted it with beans.' },
  );

  await ctx.post({ text: 'Paint the shed.' });
  await ctx.settle();
  await ctx.post({ text: 'What did the painting return?' });
  await ctx.settle();

  const startsWithIt = ctx.requests[0]?.tools.some((tool) => tool.name === 'results_read');
  const read = ctx.requests.at(-1)?.messages.at(-1);

  expect({ startsWithIt, read }).toMatchObject({
    startsWithIt: false,
    read: { role: 'result', name: 'results_read', isError: false },
  });
});

test('it keeps one transcript when a server connects, a trigger arrives and the zone changes', async () => {
  const ctx = await setupTest({ startsLoaded: ['time.now'] });

  ctx.columns.set('conversation', [
    'time.now',
    'market.open',
    'tasks.create',
    'time.at',
    toBroughtReach('market'),
  ]);

  ctx.script({ text: 'Hello.' }, { text: 'I can greet the baker.' }, { text: 'As before.' });

  await ctx.post({ text: 'Hi.' });
  await ctx.settle();
  await ctx.act('market.open', { name: 'bakery', words: ['greet'] });

  ctx.columns.set('conversation', [...(ctx.columns.get('conversation') ?? []), 'time.repeats']);

  ctx.zone.name = 'Australia/Sydney';

  await ctx.post({ text: 'What is new?' });
  await ctx.settle();
  await ctx.post({ text: 'And now?' });
  await ctx.settle();

  const openings = await ctx.readOpenings();

  const [first, , last] = ctx.requests;

  const told = last?.messages.filter(
    (message) => message.role === 'user' && message.text.includes('New tools: bakery_greet.'),
  );

  expect({
    openings,
    system: last?.system,
    tools: last?.tools,
    kept: last?.messages.slice(0, first?.messages.length),
    told: told?.length,
  }).toStrictEqual({
    openings: ['first'],
    system: first?.system,
    tools: first?.tools,
    kept: [...(first?.messages ?? [])],
    told: 1,
  });
});

test('it gives no new form with a refusal of a tool that is as it was loaded', async () => {
  const ctx = await setupTest({ startsLoaded: ['time.now'] });

  ctx.script(
    { toolUses: [{ name: 'tool_search', input: { query: 'paint' } }] },
    { toolUses: [{ name: 'shed_paint', input: {} }] },
    { text: 'I need a subject.' },
  );

  await ctx.post({ text: 'Paint something.' });
  await ctx.settle();

  expect(ctx.requests[2]?.messages.at(-1)).toMatchObject({
    name: 'shed_paint',
    text: "data must have required property 'subject'",
  });
});

test('it asks the context sources again with what a tool changed, and shows the model what they give before it answers', async () => {
  const heard: Changed[] = [];

  const ctx = await setupTest({
    contextSources: [
      (query) => {
        heard.push(...query.changed);

        return Promise.resolve(
          query.changed.map((change) => ({
            title: 'Earlier plantings',
            text: `Earlier you grew ${change.text} by the north wall.`,
            sources: [],
          })),
        );
      },
    ],
  });

  ctx.script(
    {
      toolUses: [
        { name: 'yard_plant', input: { seed: 'beans' } },
        { name: 'time_now', input: {} },
      ],
    },
    { text: 'Planted.' },
  );

  await ctx.post({ text: 'Plant the beans.' });

  expect({ heard, read: JSON.stringify(ctx.requests.at(-1)?.messages) }).toStrictEqual({
    heard: [{ operation: 'yard.plant', text: 'beans' }],
    read: expect.stringContaining('Earlier you grew beans by the north wall.'),
  });
});

test('it asks the context sources with what an approved action changed, as its result comes', async () => {
  const heard: Changed[] = [];

  const ctx = await setupTest({
    asks: ['yard.plant'],
    contextSources: [
      (query) => {
        heard.push(...query.changed);

        return Promise.resolve(
          query.changed.map((change) => ({
            title: 'Earlier plantings',
            text: `Earlier you grew ${change.text} by the north wall.`,
            sources: [],
          })),
        );
      },
    ],
  });

  ctx.script(
    { toolUses: [{ name: 'yard_plant', input: { seed: 'beans' } }] },
    { text: 'I asked you.' },
    { text: 'Planted.' },
  );

  await ctx.post({ text: 'Plant the beans.' });

  const heardBefore = [...heard];

  await ctx.answer('approve');

  expect({
    heardBefore,
    heard,
    read: JSON.stringify(ctx.requests.at(-1)?.messages),
  }).toStrictEqual({
    heardBefore: [],
    heard: [{ operation: 'yard.plant', text: 'beans' }],
    read: expect.stringContaining('Earlier you grew beans by the north wall.'),
  });
});

test.each<{ when: string; asks: string[]; replies: string[]; answers: 'approve'[] }>([
  { when: 'that ran at once', asks: [], replies: ['Planted.'], answers: [] },
  {
    when: 'that you approved later',
    asks: ['yard.plant'],
    replies: ['I asked you.', 'Planted.'],
    answers: ['approve'],
  },
])(
  'it keeps no context given for the change of an action $when once what it changed is forgotten',
  async (row) => {
    const ctx = await setupTest({
      asks: row.asks,
      contextSources: [
        (query) =>
          Promise.resolve(
            query.changed.map((change) => ({
              title: 'Earlier plantings',
              text: `Earlier you grew ${change.text} by the north wall.`,
              sources: [],
            })),
          ),
      ],
    });

    ctx.script(
      { toolUses: [{ name: 'yard_plant', input: { seed: 'marigolds' } }] },
      ...row.replies.map((text) => ({ text })),
    );

    await ctx.post({ text: 'Plant what we chose.' });
    await Promise.all(row.answers.map((choice) => ctx.answer(choice)));
    await ctx.settle();

    const before = await ctx.readKindsHolding('marigolds by the north wall');

    await ctx.act('kernel.forget', { subject: { type: 'yard.seed', id: 'marigolds' } });

    const after = await ctx.readKindsHolding('marigolds by the north wall');

    expect({ before, after }).toStrictEqual({ before: ['agent.context'], after: [] });
  },
);

test('it erases what a source gave for two approved actions once what one of them changed is forgotten, and keeps the other result', async () => {
  const heard: Changed[][] = [];

  const ctx = await setupTest({
    asks: ['yard.plant'],
    contextSources: [
      (query) => {
        heard.push([...query.changed]);

        return Promise.resolve(
          query.changed.map((change) => ({
            title: 'Earlier plantings',
            text: `Earlier you grew ${change.text} by the north wall.`,
            sources: [],
          })),
        );
      },
    ],
  });

  const gate = Promise.withResolvers<void>();

  ctx.script(
    {
      toolUses: [
        { name: 'yard_plant', input: { seed: 'marigolds' } },
        { name: 'yard_plant', input: { seed: 'beans' } },
      ],
    },
    { text: 'I asked you.' },
    { text: 'Still waiting.', gate: gate.promise },
    { text: 'Both are planted.' },
    { text: 'The beans are in.' },
  );

  await ctx.post({ text: 'Plant what we chose.' });
  await ctx.post({ text: 'Any news?' });

  // Both results wait behind the turn that is open, so the next turn reads them together.
  await ctx.answer('approve');
  await ctx.answer('approve');

  gate.resolve();

  await ctx.settle();

  const before = await ctx.readKindsHolding('by the north wall');

  await ctx.act('kernel.forget', { subject: { type: 'yard.seed', id: 'marigolds' } });

  const after = await ctx.readKindsHolding('by the north wall');

  await ctx.post({ text: 'What did you plant?' });
  await ctx.settle();

  const sent = JSON.stringify(ctx.requests.at(-1)?.messages);

  expect({
    heard: heard.filter((changed) => changed.length > 0),
    before,
    after,
    hasMarigolds: sent.includes('marigolds'),
    hasBeans: sent.includes('beans'),
  }).toStrictEqual({
    heard: [
      [
        { operation: 'yard.plant', text: 'marigolds' },
        { operation: 'yard.plant', text: 'beans' },
      ],
    ],
    before: ['agent.context'],
    after: [],
    hasMarigolds: false,
    hasBeans: true,
  });
});

test.each([
  { what: 'the persona', input: { kind: 'persona', text: 'You keep the key under the blue pot.' } },
  {
    what: 'the override of the session prompt',
    input: {
      kind: 'override',
      prompt: 'session',
      parts: { output: 'You keep the key under the blue pot.' },
      template: null,
    },
  },
])('it leaves no words of $what once it is forgotten, and opens a new transcript', async (row) => {
  const ctx = await setupTest({ hasOwnPrompts: true, sendsBytes: true });
  const item = await ctx.changePrompt(row.input);

  await ctx.act('models.keep-copies', { forHours: 'always' });

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.post({ text: 'Water the beans.' });

  const traces = await ctx.forgetAndReadTraces(item, 'under the blue pot');

  await ctx.post({ text: 'And the peas.' });

  const reasons = await ctx.readOpenings();

  const [first, second] = ctx.requests;

  expect({
    traces,
    reasons,
    first: first?.system.includes('under the blue pot'),
    second: second?.system.includes('under the blue pot'),
    keepsMessages: JSON.stringify(second?.messages).includes('Water the beans.'),
  }).toStrictEqual({
    traces: {
      before: [
        'log: kernel.action-started',
        'log: instructions.prompt-written',
        'log: kernel.action-described',
        'log: agent.opened',
        'file: copy 1',
      ],
      after: [],
    },
    reasons: ['first', 'forget'],
    first: true,
    second: false,
    keepsMessages: true,
  });
});

test('it leaves no words of something forgotten in what a failed task tells the conversation', async () => {
  const ctx = await setupTest({ hasOwnPrompts: true, sendsBytes: true });

  await ctx.act('models.keep-copies', { forHours: 'always' });

  ctx.script(
    {
      toolUses: [{ name: 'yard_plant', input: { seed: 'marigolds' } }],
      when: ctx.isSeeds,
    },
    {
      fail: { error: 'invalid_request', detail: 'cannot read "planted marigolds"' },
      when: ctx.isSeeds,
    },
    { text: 'Noted.', when: (request) => !ctx.isSeeds(request) },
  );

  await ctx.act('tasks.create', {
    name: 'Seeds',
    brief: 'Sort the seed tins.',
  });

  const heard = JSON.stringify(ctx.requests.findLast((request) => !ctx.isSeeds(request))?.messages);

  const traces = await ctx.forgetAndReadTraces(
    { type: 'yard.seed', id: 'marigolds' },
    'planted marigolds',
  );

  expect({ heard: heard.includes('planted marigolds'), traces }).toStrictEqual({
    heard: true,
    traces: {
      before: [
        'log: kernel.action-settled',
        'log: agent.tool-use-ended',
        'log: agent.request-ended',
        'log: threads.delivered',
        'log: agent.input',
        'file: copy 2',
        'file: copy 3',
      ],
      after: [],
    },
  });
});
