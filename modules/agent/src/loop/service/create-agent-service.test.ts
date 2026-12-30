import { expect, test } from 'bun:test';
import { text } from '@heynixie/threads';
import { buildMessage } from '@heynixie/threads/test-utils';
import type { MessageReader } from '../../surfaces/types.ts';
import type { ModelRequest } from '../../types.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

type Garden = Awaited<ReturnType<typeof startGarden>>;

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden(options);

  return {
    ...garden,
    isFor: (words: string) => (request: ModelRequest) =>
      JSON.stringify(request.messages).includes(words),

    // The words of each message of one request, in order.
    readWords: (index: number) =>
      (garden.requests[index]?.messages ?? []).map((message) =>
        message.role === 'assistant'
          ? message.content
              .map((block) => (block.type === 'tool-use' ? `(${block.name})` : block.text))
              .join('')
          : message.text,
      ),
  };
}

test('it answers a message in the commit that keeps the reply, the log line and the end of the turn', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello, Robin.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const log = await ctx.readLog();

  const [request] = ctx.requests;

  expect({ log, system: request?.system, messages: request?.messages }).toStrictEqual({
    log: ['said: Hello, Robin.', 'turn finished'],
    system: 'You tend a garden.',
    messages: [
      {
        role: 'user',
        text: '<owner-message from="Robin" sent="Thu 1 Jan, 00:00, UTC">\nHi.\n</owner-message>',
      },
    ],
  });
});

test('it asks for a summary at the share of the window and in the words that the deployment sets', async () => {
  const usage = { inputTokens: 400, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({
    contextWindow: 1000,
    loop: { compactionThreshold: 0.3, headsUp: 0.2, summaryTokens: 1000 },
    renderCompaction: (_threadID, words) => `Sum up the garden in ${words} words.`,
  });

  ctx.script(
    { text: 'The kale is in.', usage },
    { text: 'We planted the kale.' },
    { text: 'Water it at noon.' },
  );

  await ctx.say('Is the kale in?');
  await ctx.settle();
  await ctx.say('When do I water it?');
  await ctx.settle();

  expect(ctx.readWords(1).at(-1)).toInclude('Sum up the garden in 700 words.');
  expect(ctx.readWords(2)[0]).toInclude('We planted the kale.');
});

test('it opens a transcript after a summary with no more of the recent talk than the deployment sets', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({ contextWindow: 1000, loop: { recentTokens: 0 } });

  ctx.script(
    { text: 'The kale is in.', usage },
    { text: 'We planted something green.' },
    { text: 'Water it at noon.' },
  );

  await ctx.say('Is the kale in?');
  await ctx.settle();
  await ctx.say('When do I water it?');
  await ctx.settle();

  expect(ctx.readWords(2).join('\n')).not.toInclude('Is the kale in?');
});

test('it records why a turn failed without exposing the provider response', async () => {
  const ctx = await setupTest({ loop: { unansweredLimit: 1 } });

  await ctx.plant('prices');

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue was full' } });

  await ctx.sayTo('prices', 'Read the price list.');
  await ctx.settle();

  ctx.clock.advance(60_000);

  await ctx.settle();

  const bounds = { fromSeq: 0, toSeq: Number.MAX_SAFE_INTEGER };

  const failures = await ctx.readTurnFailures({ ...bounds, threadID: 'prices' });
  const other = await ctx.readTurnFailures({ ...bounds, threadID: 'other' });

  expect(failures).toStrictEqual([
    {
      turnID: expect.any(String),
      seq: expect.any(Number),
      atMs: expect.any(Number),
      reason: 'unanswered',
    },
  ]);

  expect(other).toStrictEqual([]);
});

test('it runs a tool use and offers the model no operation of a context source', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({
    tools: ctx.requests[0]?.tools.map((tool) => tool.name),
    dug: ctx.dug,
    result: ctx.requests[1]?.messages.at(-1),
  }).toStrictEqual({
    tools: ['garden_dig', 'turn_end_silently'],
    dug: ['north'],
    result: {
      role: 'result',
      toolUseID: 'call-1',
      name: 'garden_dig',
      isError: false,
      text: 'The north bed is dug.',
    },
  });
});

test('it never runs a use again that a crash cut inside its action, and the model reads that nobody knows', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'I will look.' },
  );

  ctx.hooks.digging = () => {
    delete ctx.hooks.digging;

    return ctx.crash();
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  const log = await ctx.readLog();

  expect({ dug: ctx.dug, result: ctx.requests[1]?.messages.at(-2), log }).toStrictEqual({
    dug: ['north'],
    result: {
      role: 'result',
      toolUseID: 'call-1',
      name: 'garden_dig',
      isError: true,
      text: "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
    },
    log: ['said: I will look.', 'turn finished'],
  });
});

test('it gives the model the real result of an action that a crash cut off before it was kept', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  ctx.hooks.acted = () => {
    delete ctx.hooks.acted;

    return ctx.crash();
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  expect({ dug: ctx.dug, words: ctx.readWords(1).slice(-2) }).toStrictEqual({
    dug: ['north'],
    words: [
      'The north bed is dug.',
      expect.stringMatching(
        /^<system-message type="task-state" [^>]+>\nThese are the proposals and actions in nixie’s records, which a summary may have lost\.\nActions:\n- action act_\w+ \(garden_dig\): done\n<\/system-message [^>]+>$/u,
      ),
    ],
  });
});

test('it gives the model the result of an action whose input reads differently after the crash', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  ctx.hooks.acted = () => {
    delete ctx.hooks.acted;

    return ctx.crash({ bedSuffix: ' end' });
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  expect({ dug: ctx.dug, result: ctx.readWords(1)[2] }).toStrictEqual({
    dug: ['north'],
    result: 'The north bed is dug.',
  });
});

test('it tells a turn once where its actions stand when a second crash cuts the request that read it', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Lost.', gate: new Promise(() => {}) },
    { text: 'Dug.' },
  );

  ctx.hooks.acted = () => {
    delete ctx.hooks.acted;

    return ctx.crash();
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  void ctx.crash();

  await ctx.waitForStart();

  const counts = ctx.requests.map(
    (_, index) =>
      ctx.readWords(index).filter((words) => words.startsWith('<system-message type="task-state" '))
        .length,
  );

  expect(counts).toStrictEqual([0, 1, 1]);
});

test('it tells the model that a turn moves to after a restart where the turn stands', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.say('Is it dug?');
  await ctx.settle();
  await ctx.restart();

  ctx.script({ text: 'It is dug.' });

  ctx.model.provider = 'orchard';

  await ctx.connect('orchard');

  ctx.clock.advance(60_000);

  await ctx.settle();

  const words = ctx.readWords(2);

  expect({
    count: ctx.requests.length,
    hasResult: words.includes('The north bed is dug.'),
    states: words.filter((line) => line.startsWith('<system-message type="task-state" ')).length,
  }).toStrictEqual({ count: 3, hasResult: true, states: 1 });
});

test('it tells a cut turn of a proposal that the user approved, beside the action it became', async () => {
  const ctx = await setupTest({ asks: ['garden.dig'] });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Lost.', gate: new Promise(() => {}) },
    { text: 'Dug.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.approve();

  void ctx.crash();

  await ctx.waitForStart();

  const state = ctx
    .readWords(2)
    .find((words) => words.startsWith('<system-message type="task-state" '));

  expect(state?.split('\n').slice(2, -1)).toStrictEqual([
    'Proposals:',
    expect.stringMatching(/^- proposal \w+ \(action\): approved by Robin$/u),
    'Actions:',
    expect.stringMatching(/^- action act_\w+ \(garden_dig\): done$/u),
  ]);
});

test('it words a message with the name of an operation that the thread may not run', async () => {
  const ctx = await setupTest();

  const found: (string | undefined)[] = [];

  ctx.script({ text: 'Hello.' });

  ctx.hooks.reading = (reader) => {
    found.push(reader.findListing('kernel.questions')?.operation);

    return Promise.resolve();
  };

  await ctx.say('Hi.');
  await ctx.settle();

  expect({ found, tools: ctx.requests[0]?.tools.map((tool) => tool.name) }).toStrictEqual({
    found: ['kernel.questions'],
    tools: ['garden_dig', 'turn_end_silently'],
  });
});

test('it asks once, in the words of the user, for a message on the page of the user', async () => {
  const ctx = await setupTest();

  const readers: MessageReader[] = [];

  ctx.hooks.reading = (reader) => {
    readers.push(reader);

    return Promise.resolve();
  };

  await ctx.wordForUser(buildMessage({ declaredBy: text, value: { text: 'The peas are up.' } }));

  expect(readers).toMatchObject([{ threadID: 'bed', isForUser: true, triesOnce: true }]);
});

test('it only looks up a cut use once the user has ended the turn, and says so when it never ran', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'I see.' },
  );

  ctx.hooks.acted = async () => {
    delete ctx.hooks.acted;

    await ctx.interrupt();
    await ctx.crash();
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  ctx.hooks.asking = async () => {
    delete ctx.hooks.asking;

    await ctx.interrupt();
    await ctx.crash();
  };

  await ctx.say('And the south one.');
  await ctx.settle();
  await ctx.waitForStart();
  await ctx.say('Well?');
  await ctx.settle();

  const results = ctx.requests[2]?.messages.filter((message) => message.role === 'result');

  expect({ dug: ctx.dug, results: results?.map((result) => result.text) }).toStrictEqual({
    dug: ['north'],
    results: ['The north bed is dug.', 'This call did not run: Robin interrupted the turn.'],
  });
});

test.each<{
  title: string;
  end: (garden: Garden) => Promise<unknown>;
  isAborted: boolean;
}>([
  {
    title: 'as interrupted once the user has ended the turn',
    end: (garden) => garden.interrupt(),
    isAborted: true,
  },
  {
    title: 'as one that goes on while the turn is open',
    end: () => Promise.resolve(),
    isAborted: false,
  },
])('it hands on a use that a crash cut $title', async (row) => {
  const heard: boolean[] = [];

  const ctx = await setupTest({
    tools: [
      {
        name: 'watch_gate',
        description: 'Watches the gate until somebody opens it.',
        inputSchema: {},
        answer: async (use) => {
          heard.push(use.signal.aborted);

          await ctx.hooks.acted?.('none');

          return {
            kind: 'done',
            text: 'It opened.',
            isError: false,
            sources: [],
          };
        },
      },
    ],
  });

  ctx.script({ toolUses: [{ name: 'watch_gate', input: {} }] }, { text: 'It is open.' });

  ctx.hooks.acted = async () => {
    delete ctx.hooks.acted;

    await row.end(ctx);
    await ctx.crash();
  };

  await ctx.say('Watch the gate.');
  await ctx.settle();
  await ctx.waitForStart();

  expect(heard).toStrictEqual([false, row.isAborted]);
});

test('it keeps nothing of a final answer that a crash cut inside its commit, and all of it once after', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Lost.' }, { text: 'Kept.' });

  ctx.hooks.replied = () => {
    delete ctx.hooks.replied;

    return ctx.crash();
  };

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.waitForStart();

  const log = await ctx.readLog();
  const kinds = await ctx.readRecordKinds();

  expect({
    log,
    kinds: kinds.filter((kind) => kind === 'message' || kind === 'turn-ended'),
  }).toStrictEqual({ log: ['said: Kept.', 'turn finished'], kinds: ['message', 'turn-ended'] });
});

test('it sends the request again after a crash that came before the final answer committed', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Lost.', gate: new Promise(() => {}) }, { text: 'Kept.' });

  await ctx.say('Hi.');
  await ctx.settle();

  void ctx.crash();

  await ctx.waitForStart();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['said: Kept.', 'turn finished']);
});

test('it reuses an answer that a hook refused once a message it read is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'The spare key is under the oak.' }, { text: 'Hello.' });

  ctx.hooks.replied = () => Promise.reject(new Error('the shelf is full'));

  await ctx.say('Hi.');

  const forgotten = await ctx.say('The spare key is under the oak.');

  await ctx.settle();
  await ctx.forget(forgotten);

  delete ctx.hooks.replied;
  ctx.clock.advance(300_000);

  await ctx.settle();

  const log = await ctx.readLog();
  const texts = await ctx.readRecordTexts();

  expect({
    count: ctx.requests.length,
    log,
    copies: texts.filter((one) => one.includes('oak')),
  }).toStrictEqual({
    count: 1,
    log: ['said: The spare key is under the oak.', 'turn finished'],
    copies: [expect.any(String), expect.any(String)],
  });
});

test('it drops an answer that a hook refused when the user interrupts as it is tried again', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();

  ctx.script({ text: 'Lost.' }, { text: 'Paid again.' });

  ctx.hooks.replied = () => Promise.reject(new Error('the shelf is full'));

  await ctx.say('Hi.');
  await ctx.settle();

  delete ctx.hooks.replied;

  ctx.hooks.choosing = () => {
    reached.resolve();

    return opened.promise;
  };

  ctx.clock.advance(300_000);

  await reached.promise;

  // The model is read in a transaction, so the interrupt commits as soon as that one is over.
  const interrupting = ctx.interrupt();

  opened.resolve();

  await interrupting;

  await ctx.settle();

  expect({
    count: ctx.requests.length,
    log: await ctx.readLog(),
    ends: ctx.updates.flatMap((update) => (update.kind === 'turn-ended' ? [update.outcome] : [])),
  }).toStrictEqual({ count: 1, log: ['turn interrupted'], ends: ['interrupted'] });
});

test('it reuses an answer that a hook refused when a message it read is forgotten as it is tried again', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();

  ctx.script({ text: 'The spare key is under the oak.' }, { text: 'Hello.' });

  ctx.hooks.replied = () => Promise.reject(new Error('the shelf is full'));

  await ctx.say('Hi.');

  const forgotten = await ctx.say('The spare key is under the oak.');

  await ctx.settle();

  delete ctx.hooks.replied;

  ctx.hooks.choosing = () => {
    reached.resolve();

    return opened.promise;
  };

  ctx.clock.advance(300_000);

  await reached.promise;

  // The model is read in a transaction, so the forget commits as soon as that one is over.
  const forgetting = ctx.forget(forgotten);

  opened.resolve();

  await forgetting;

  await ctx.settle();

  expect({ count: ctx.requests.length, log: await ctx.readLog() }).toStrictEqual({
    count: 1,
    log: ['said: The spare key is under the oak.', 'turn finished'],
  });
});

test('it reuses an answer that a hook refused once a message from before the summary, which it read, is forgotten', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  ctx.script(
    {
      text: 'Noted.',
      usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'We talked about the garden.' },
    { text: 'The spare key is under the oak.' },
    { text: 'Hello.' },
  );

  const forgotten = await ctx.say('The spare key is under the oak.');

  await ctx.settle();

  ctx.hooks.replied = () => Promise.reject(new Error('the shelf is full'));

  await ctx.say('Hi.');
  await ctx.settle();

  delete ctx.hooks.replied;

  await ctx.forget(forgotten);

  ctx.clock.advance(300_000);

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual([
    'said: Noted.',
    'turn finished',
    'said: The spare key is under the oak.',
    'turn finished',
  ]);
});

test('it tries a hook that throws again with the same answer, and asks the model for no other', async () => {
  const ended: string[] = [];

  const ctx = await setupTest({
    onRequestEnded: () => {
      ended.push('request');

      return 'go-on';
    },
  });

  const tries: string[] = [];

  ctx.script({ text: 'Hello.' }, { text: 'Paid again.' });

  ctx.hooks.replied = () => {
    tries.push('reply');

    return Promise.reject(new Error('the shelf is full'));
  };

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  delete ctx.hooks.replied;
  ctx.clock.advance(300_000);

  await ctx.settle();

  const records = await ctx.readRecords();

  const replies = records.flatMap((record) =>
    record.kind === 'message' ? [record.reply?.id] : [],
  );

  const streamed = ctx.updates.flatMap((update) =>
    update.kind === 'text-delta' ? [update.messageID] : [],
  );

  expect(replies).toStrictEqual([expect.any(String)]);
  expect(replies).toStrictEqual(streamed);

  expect({
    count: ctx.requests.length,
    ended,
    tries: tries.length,
    log: await ctx.readLog(),
  }).toStrictEqual({
    count: 1,
    ended: ['request'],
    tries: 2,
    log: ['said: Hello.', 'turn finished'],
  });
});

test('it runs both uses of a turn whose answers give their tool uses one ID, and each hears its own result', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ id: 'call-1', name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ id: 'call-1', name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'Both dug.' },
  );

  await ctx.say('Dig both beds.');
  await ctx.settle();

  expect({ dug: ctx.dug, words: ctx.readWords(2).slice(1) }).toStrictEqual({
    dug: ['north', 'south'],
    words: ['(garden_dig)', 'The north bed is dug.', '(garden_dig)', 'The south bed is dug.'],
  });
});

test('it gives a message sent during a turn to the next request, after the result of the tool use that ran', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

  ctx.hooks.digging = async () => {
    await ctx.say('Only the edge.');
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({ count: ctx.requests.length, words: ctx.readWords(1).slice(1) }).toStrictEqual({
    count: 2,
    words: ['(garden_dig)', 'The north bed is dug.', expect.stringContaining('Only the edge.')],
  });
});

test('it starts no turn for a message that wakes nobody, and reads it on the next one', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Both read.' });

  await ctx.say('The hose leaks.', false);
  await ctx.settle();

  const before = ctx.requests.length;

  await ctx.say('Hi.');
  await ctx.settle();

  expect({ before, words: ctx.readWords(0) }).toStrictEqual({
    before: 0,
    words: [expect.stringContaining('The hose leaks.'), expect.stringContaining('Hi.')],
  });
});

test('it takes a message that comes while no model is set, on a transcript past the compaction threshold', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
    { text: 'We said hello.' },
    { text: 'Here again.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.model.isSet = false;

  await ctx.say('Still there?');
  await ctx.settle();
  await ctx.say('Hello?');
  await ctx.settle();

  ctx.model.isSet = true;

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect({ count: ctx.requests.length, words: ctx.readWords(2) }).toStrictEqual({
    count: 3,
    words: [
      expect.stringContaining('We said hello.'),
      expect.stringContaining('Hi.'),
      'Hello.',
      expect.stringContaining('Still there?'),
      expect.stringContaining('Hello?'),
    ],
  });
});

test('it tells the model once how long a pause of nixie held its work', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Good.' });

  await ctx.pause();
  await ctx.tell('The seeds shipped.');

  ctx.clock.advance(2 * 3_600_000);

  await ctx.resume();
  await ctx.settle();
  await ctx.say('All well?');
  await ctx.settle();

  const counts = ctx.requests.map(
    (request) => JSON.stringify(request.messages).split('You were held from').length - 1,
  );

  expect(counts).toStrictEqual([1, 1]);
});

test.each([
  { title: 'asks the model nothing more for a runner that a hold stops', options: {}, asked: 1 },
  {
    title: 'goes on asking the model for a runner that no hold stops',
    options: { runsWhileHeld: true },
    asked: 2,
  },
] as const)('it $title, once a restored store is held during a turn', async (row) => {
  const ctx = await setupTest(row.options);

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  ctx.hooks.digging = ctx.writeRestored;

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({ dug: ctx.dug, asked: ctx.requests.length }).toStrictEqual({
    dug: ['north'],
    asked: row.asked,
  });
});

test('it tries a busy model again while a restored store is held, for a runner that no hold stops', async () => {
  const ctx = await setupTest({ runsWhileHeld: true });

  ctx.script({ fail: { error: 'overloaded', detail: 'the queue is long' } }, { text: 'Hello.' });

  await ctx.writeRestored();
  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(3_600_000);

  await ctx.settle();

  expect({ asked: ctx.requests.length, log: await ctx.readLog() }).toStrictEqual({
    asked: 2,
    log: ['said: Hello.', 'turn finished'],
  });
});

test('it compacts a full transcript and answers while a restored store is held, for a runner that no hold stops', async () => {
  const ctx = await setupTest({ runsWhileHeld: true, contextWindow: 1000 });

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
    },
    { text: 'We said hello.' },
    { text: 'Here again.' },
  );

  await ctx.writeRestored();
  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Still there?');
  await ctx.settle();

  expect({ asked: ctx.requests.length, log: await ctx.readLog() }).toStrictEqual({
    asked: 3,
    log: ['said: Hello.', 'turn finished', 'said: Here again.', 'turn finished'],
  });
});

test('it sends nothing but its answer while a restored store is held, for a runner that no hold stops, until the user resumes', async () => {
  const ctx = await setupTest({ runsWhileHeld: true, hasOrdering: true });

  ctx.script(
    { toolUses: [{ name: 'garden_order', input: { bed: 'north' } }] },
    { text: 'The order waits for you.' },
    { text: 'The seeds are ordered.' },
  );

  await ctx.writeRestored();
  await ctx.say('Order seeds for the north bed.');
  await ctx.settle();

  const held = { log: await ctx.readLog(), ordered: [...ctx.ordered] };

  await ctx.resume();
  await ctx.settle();

  expect({ held, ordered: ctx.ordered }).toStrictEqual({
    held: { log: ['said: The order waits for you.', 'turn finished'], ordered: [] },
    ordered: ['north'],
  });
});

test('it orders nothing again for an answer whose actions a restored copy lacks, and still makes a change inside nixie', async () => {
  const ctx = await setupTest({ hasOrdering: true, hasPlanting: true });

  ctx.script(
    {
      toolUses: [
        { name: 'garden_plant', input: { bed: 'north' } },
        { name: 'garden_order', input: { bed: 'north' } },
      ],
    },
    { text: 'I will look.' },
  );

  ctx.hooks.asking = async () => {
    delete ctx.hooks.asking;

    await ctx.writeRestored();
    await ctx.crash();
  };

  await ctx.say('Plant the north bed, and order seeds for it.');
  await ctx.settle();
  await ctx.waitForStart();
  await ctx.resume();
  await ctx.settle();

  const results = ctx.requests[1]?.messages.filter((message) => message.role === 'result');

  expect({ ordered: ctx.ordered, results: results?.map((result) => result.text) }).toStrictEqual({
    ordered: [],
    results: [
      'The north bed is planted.',
      "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
    ],
  });
});

test('it orders once for an answer whose action an ordinary crash cut before it began', async () => {
  const ctx = await setupTest({ hasOrdering: true });

  ctx.script(
    { toolUses: [{ name: 'garden_order', input: { bed: 'north' } }] },
    { text: 'The seeds are ordered.' },
  );

  ctx.hooks.asking = () => {
    delete ctx.hooks.asking;

    return ctx.crash();
  };

  await ctx.say('Order seeds for the north bed.');
  await ctx.settle();
  await ctx.waitForStart();

  expect(ctx.ordered).toStrictEqual(['north']);
});

test.each([
  { title: 'the conversation', threadID: 'bed' },
  { title: 'a thread that works for a run', threadID: 'plot' },
])(
  'it tells $title once of a restore that cut a request, before the turn asks again',
  async (row) => {
    const ctx = await setupTest();

    const cut = ctx.scriptHeld({ text: 'Lost.' });

    ctx.script(
      { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
      { text: 'Dug.' },
      { text: 'Yes.' },
    );

    await ctx.plant('plot');
    await ctx.sayTo(row.threadID, 'Dig the north bed.');

    await cut.entered;

    await ctx.writeRestored();
    await ctx.crashNow();

    // One that waits through the hold joins the turn before its next request.
    await ctx.sayTo(row.threadID, 'Use the small spade.');
    await ctx.resume();
    await ctx.settle();
    await ctx.sayTo(row.threadID, 'Is it done?');
    await ctx.settle();

    const counts = ctx.requests.map(
      (request) =>
        JSON.stringify(request.messages).split('nixie was restored from a backup').length - 1,
    );

    expect(counts).toStrictEqual([0, 1, 1, 1]);
  },
);

test('it tells a turn once of the restore that cut it, while nixie is still held', async () => {
  const ctx = await setupTest({ runsWhileHeld: true });

  const cut = ctx.scriptHeld({ text: 'Lost.' });

  ctx.script({ text: 'The north bed is dug.' }, { text: 'Yes.' });

  await ctx.say('Is the north bed dug?');

  await cut.entered;

  await ctx.writeRestored();
  await ctx.crashNow();
  await ctx.settle();
  await ctx.say('Are you sure?');
  await ctx.settle();

  const counts = ctx.requests.map(
    (request) =>
      JSON.stringify(request.messages).split('nixie was restored from a backup').length - 1,
  );

  expect(counts).toStrictEqual([0, 1, 1]);
});

test('it orders what the model asks for after a restore', async () => {
  const ctx = await setupTest({ hasOrdering: true });

  ctx.script(
    { toolUses: [{ name: 'garden_order', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'garden_order', input: { bed: 'north' } }] },
    { text: 'The seeds are ordered.' },
  );

  ctx.hooks.asking = async () => {
    delete ctx.hooks.asking;

    await ctx.writeRestored();
    await ctx.crash();
  };

  await ctx.say('Order seeds for the north bed.');
  await ctx.settle();
  await ctx.waitForStart();
  await ctx.resume();
  await ctx.settle();

  expect(ctx.ordered).toStrictEqual(['north']);
});

test('it ends an interrupted turn at once, and the thread answers its next message', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Digging', gate: new Promise(() => {}) }, { text: 'Only the edge, then.' });

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const interrupted = await ctx.readLog();

  await ctx.say('Only the edge.');
  await ctx.settle();

  expect({ interrupted, log: await ctx.readLog() }).toStrictEqual({
    interrupted: ['turn interrupted'],
    log: ['turn interrupted', 'said: Only the edge, then.', 'turn finished'],
  });
});

test('it ends an interrupted turn at once while an action is stuck, and the model reads that nobody knows whether it ran', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'I will look.' },
  );

  const gate = Promise.withResolvers<void>();

  ctx.hooks.digging = () => gate.promise;

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const interrupted = await ctx.readLog();

  await ctx.say('Well?');
  await ctx.settle();

  gate.resolve();

  expect({ interrupted, words: ctx.readWords(1).slice(1) }).toStrictEqual({
    interrupted: ['turn interrupted'],
    words: [
      '(garden_dig)',
      "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
      expect.stringContaining('Well?'),
    ],
  });
});

test('it names the action of a tool use that the user interrupted, whose words stay when the action is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  const gate = Promise.withResolvers<void>();

  ctx.hooks.digging = () => gate.promise;

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const query = { threadID: 'bed', limit: 10, fromSeq: 0, toSeq: Number.MAX_SAFE_INTEGER };

  const before = await ctx.readToolUses(query);
  const results = await ctx.readResults({});

  gate.resolve();

  await ctx.forgetAction(before.calls[0]?.actionID ?? '');
  await ctx.settle();

  const after = await ctx.readToolUses(query);

  const forgotten = after.calls.map((call) => [call.input, call.result]);

  expect({ cut: before.calls[0], results, forgotten }).toStrictEqual({
    cut: {
      seq: expect.toBeNumber(),
      turnID: expect.toBeString(),
      atMs: expect.toBeNumber(),
      name: 'garden_dig',
      actionID: expect.toBeString(),
      outcome: 'unknown',
      input: '{"bed":"north"}',
      result:
        "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
    },

    // The words above are nixie's own, so there is no result to read back.
    results: expect.toContainEntry(['value', { results: [], next: null }]),
    forgotten: [[before.calls[0]?.input ?? null, before.calls[0]?.result ?? null]],
  });
});

test('it stops the action that runs, and the tool that uses it, once the user interrupts', async () => {
  const heard: AbortSignal[] = [];

  const ctx = await setupTest({
    tools: [
      {
        name: 'watch_gate',
        description: 'Watches the gate until somebody opens it.',
        inputSchema: {},
        answer: (use) => {
          heard.push(use.signal);

          return new Promise(() => {});
        },
      },
    ],
  });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'watch_gate', input: {} }] },
  );

  const digging = Promise.withResolvers<void>();

  ctx.hooks.digging = (signal) => {
    heard.push(signal);

    return digging.promise;
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  digging.resolve();

  await ctx.say('Watch the gate.');
  await ctx.settle();

  const before = heard.map((signal) => signal.aborted);

  await ctx.interrupt();
  await ctx.settle();

  expect({ before, after: heard.map((signal) => signal.aborted) }).toStrictEqual({
    before: [true, false],
    after: [true, true],
  });
});

test('it goes on with the turn once the run may do no more of an action', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'One bed is dug.' },
  );

  await ctx.plant('peas', { 'garden.dig': 1 });
  await ctx.sayTo('peas', 'Dig both beds.');
  await ctx.settle();

  const records = await ctx.readRecords('peas');

  expect({
    dug: ctx.dug,
    outcomes: records.flatMap((record) =>
      record.kind === 'tool-use-ended' ? [record.outcome] : [],
    ),
    log: await ctx.readLog(),
  }).toStrictEqual({
    dug: ['north'],
    outcomes: ['done', 'over-limit'],
    log: ['said: One bed is dug.', 'turn finished'],
  });
});

test('it keeps the result of an action that was over when the user interrupted', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'I see.' });

  ctx.hooks.acted = () => gate.promise;

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  gate.resolve();

  await ctx.settle();
  await ctx.say('Well?');
  await ctx.settle();

  expect({ log: await ctx.readLog(), result: ctx.readWords(1)[2] }).toStrictEqual({
    log: ['turn interrupted', 'said: I see.', 'turn finished'],
    result: 'The north bed is dug.',
  });
});

test('it never starts an action that the user interrupted before it began', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'I see.' });

  ctx.hooks.asking = () => gate.promise;

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const interrupted = await ctx.readLog();

  gate.resolve();

  await ctx.say('Well?');
  await ctx.settle();

  expect({ interrupted, dug: ctx.dug, result: ctx.readWords(1)[2] }).toStrictEqual({
    interrupted: ['turn interrupted'],
    dug: [],
    result: 'This call did not run: Robin interrupted the turn.',
  });
});

test('it ends an interrupted turn at once while a context source is stuck', async () => {
  const ctx = await setupTest({ readContext: () => [() => new Promise(() => {})] });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted']);
});

test('it cuts the request of a turn that the user interrupts as the request is prepared', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Too late.', gate: new Promise(() => {}) });

  const reached = Promise.withResolvers<void>();

  ctx.hooks.choosing = () => {
    reached.resolve();

    return Promise.resolve();
  };

  await ctx.say('Hi.');

  await reached.promise;

  await ctx.interrupt();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted']);
});

test('it ends a turn that waits to retry when the user interrupts through the operation', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.interruptByName();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted']);
});

test('it ends a turn that waits to retry at once when the user interrupts it after a restart', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.restart();
  await ctx.interruptByName();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted']);
});

test('it interrupts a turn that opened just after another was interrupted', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'One', gate: new Promise(() => {}) },
    { text: 'Two', gate: new Promise(() => {}) },
  );

  await ctx.say('First.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.say('Second.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted', 'turn interrupted']);
});

test('it retries the turn of a message sent just after an interrupt', async () => {
  const ctx = await setupTest();

  const busy = { fail: { error: 'overloaded', detail: 'busy' } } as const;

  ctx.script(busy, busy, { text: 'Second, then.' });

  await ctx.say('First.');
  await ctx.settle();
  await Promise.all([ctx.interrupt(), ctx.say('Second.')]);
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted', 'said: Second, then.', 'turn finished']);
});

test('it interrupts the turn of a message sent just after an interrupt', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'busy' } },
    { text: 'Two', gate: new Promise(() => {}) },
  );

  await ctx.say('First.');
  await ctx.settle();
  await Promise.all([ctx.interrupt(), ctx.say('Second.')]);
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted', 'turn interrupted']);
});

test('it answers a message sent just after an interrupt that comes as the turn picks its next step', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Hello.' });

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.hooks.choosing = async () => {
    if (ctx.dug.length === 1) {
      reached.resolve();

      await queued.promise;
    }
  };

  await ctx.say('Dig the north bed.');

  await reached.promise;

  // The model is read in a transaction, so both writes wait for it and commit just after.
  const written = Promise.all([ctx.interrupt(), ctx.say('Hi.')]);

  queued.resolve();

  await written;

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn interrupted', 'said: Hello.', 'turn finished']);
});

test('it interrupts the turn of a message that an interrupted step read and did not take', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One', gate: new Promise(() => {}) });

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.hooks.reading = async () => {
    delete ctx.hooks.reading;
    reached.resolve();

    await queued.promise;
  };

  await ctx.say('Hi.');

  await reached.promise;

  // The message is read in a transaction, so the interrupt waits for it and commits just after.
  const interrupted = ctx.interrupt();

  queued.resolve();

  await interrupted;

  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  expect({ count: ctx.requests.length, log: await ctx.readLog() }).toStrictEqual({
    count: 1,
    log: ['turn interrupted'],
  });
});

test('it opens the turn of an idle wake that was queued as the user interrupted', async () => {
  const rendered = Promise.withResolvers<void>();

  const ctx = await setupTest({
    idleWake: {
      afterMs: 1000,
      renderText: () => {
        rendered.resolve();

        return 'It is quiet.';
      },
    },
  });

  ctx.script({ text: 'Hello.' }, { toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(1000);

  // The wake is still in its transaction, so the interrupt commits just after it.
  await rendered.promise;

  await ctx.interrupt();
  await ctx.settle();

  expect(ctx.readWords(1).at(-1)).toContain('\nIt is quiet.\n');
});

test('it wakes a thread that sat idle since the user interrupted its turn', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 1000, renderText: () => 'It is quiet.' },
  });

  ctx.script(
    { text: 'One', gate: new Promise(() => {}) },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  ctx.clock.advance(1000);

  await ctx.settle();

  expect({ last: ctx.readWords(1).at(-1), log: await ctx.readLog() }).toStrictEqual({
    last: expect.stringContaining('\nIt is quiet.\n'),
    log: ['turn interrupted', 'turn finished'],
  });
});

test('it aborts the model request of a stopped run, and two stopped ones never hold up a third', async () => {
  const ctx = await setupTest({ slots: 2 });

  ctx.script(
    { text: 'One', gate: new Promise(() => {}), when: ctx.isFor('Sow the peas') },
    { text: 'Two', gate: new Promise(() => {}), when: ctx.isFor('Sow the leeks') },
    { text: 'Sown.', when: ctx.isFor('Sow the kale') },
  );

  await ctx.plant('peas');
  await ctx.plant('leeks');
  await ctx.plant('kale');
  await ctx.sayTo('peas', 'Sow the peas.');
  await ctx.sayTo('leeks', 'Sow the leeks.');
  await ctx.settle();
  await ctx.sayTo('kale', 'Sow the kale.');
  await ctx.settle();

  const before = await ctx.readLog();

  await ctx.stopRun('peas');
  await ctx.stopRun('leeks');
  await ctx.settle();

  expect({ before, log: await ctx.readLog() }).toStrictEqual({
    before: [],
    log: ['said: Sown.', 'turn finished'],
  });
});

test.each([{ kind: 'owner' }, { kind: 'peer', inboxID: 'inlet' }] as const)(
  'it interrupts two live drafts with a waking $kind post',
  async (author) => {
    const ctx = await setupTest({ slots: 2 });

    await ctx.openPlot('ridge');

    const bed = ctx.scriptHeld({ text: 'Unfinished bed draft.' });
    const ridge = ctx.scriptHeld({ text: 'Unfinished ridge draft.' });

    await ctx.sayTo('bed', 'Check the beds.');

    await bed.entered;

    await ctx.sayTo('ridge', 'Check the ridge.');

    await ridge.entered;

    ctx.script(
      { text: 'The beds are sheltered.', when: ctx.isFor('Check the beds') },
      { toolUses: [{ name: 'turn_end_silently', input: {} }], when: ctx.isFor('Check the ridge') },
    );

    const written = await ctx.postTo({
      inboxIDs: ['bed', 'ridge'],
      words: 'Allow for wind.',
      author,
    });

    await ctx.settle();

    const bedRecords = await ctx.readRecords('bed');
    const ridgeRecords = await ctx.readRecords('ridge');
    const log = await ctx.readLog();

    expect({
      interrupted: [...bedRecords, ...ridgeRecords].flatMap((record) =>
        record.kind === 'interrupt' ? [record.post] : [],
      ),
      interruptionSources: ctx.turnEnds.flatMap((end) =>
        end.interruptedBy === undefined ? [] : [end.interruptedBy],
      ),
      bedTurns: bedRecords.flatMap((record) =>
        record.kind === 'turn-ended' ? [record.outcome] : [],
      ),
      ridgeTurns: ridgeRecords.flatMap((record) =>
        record.kind === 'turn-ended' ? [{ outcome: record.outcome, silent: record.silent }] : [],
      ),
      replies: log.filter((line) => line.startsWith('said:')),
      bedRequests: ctx.requests.filter(ctx.isFor('Check the beds')).length,
      ridgeRequests: ctx.requests.filter(ctx.isFor('Check the ridge')).length,
      newInputs: ctx.requests.filter(ctx.isFor('Allow for wind.')).length,
    }).toStrictEqual({
      interrupted: [written.post, written.post],
      interruptionSources: [written.post, written.post],
      bedTurns: ['interrupted', 'finished'],
      ridgeTurns: [
        { outcome: 'interrupted', silent: false },
        { outcome: 'finished', silent: true },
      ],
      replies: ['said: The beds are sheltered.'],
      bedRequests: 2,
      ridgeRequests: 2,
      newInputs: 2,
    });
  },
);

test('it joins a waking peer post after an active tool, without repeating the tool or sharing its result', async () => {
  const ctx = await setupTest({ slots: 2 });

  const digging = Promise.withResolvers<void>();
  const finishDig = Promise.withResolvers<void>();

  ctx.hooks.digging = async () => {
    digging.resolve();

    await finishDig.promise;
  };

  await ctx.openPlot('ridge');

  ctx.script({
    toolUses: [{ name: 'garden_dig', input: { bed: 'private trench' } }],
    when: ctx.isFor('Check the beds'),
  });

  const ridge = ctx.scriptHeld({ text: 'Ridge draft.' });

  await ctx.sayTo('bed', 'Check the beds.');
  await ctx.sayTo('ridge', 'Check the ridge.');
  await Promise.all([digging.promise, ridge.entered]);

  ctx.script(
    { text: 'Found firm soil.', when: ctx.isFor('Check the beds') },
    { text: 'Found loose gravel.', when: ctx.isFor('Check the ridge') },
  );

  await ctx.postTo({
    inboxIDs: ['bed', 'ridge'],
    words: 'Watch for runoff.',
    author: { kind: 'peer', inboxID: 'inlet' },
  });

  finishDig.resolve();

  await ctx.settle();

  const afterPost = ctx.requests.filter(ctx.isFor('Watch for runoff.'));

  expect({
    digs: ctx.dug,
    bedHasPrivateResult: afterPost
      .filter(ctx.isFor('Check the beds'))
      .some(ctx.isFor('The private trench bed is dug.')),
    ridgeHasPrivateResult: afterPost
      .filter(ctx.isFor('Check the ridge'))
      .some(ctx.isFor('private trench')),
    turns: ctx.turnEnds
      .map((end) => [end.threadID, end.outcome] as const)
      .toSorted(
        ([leftID, leftOutcome], [rightID, rightOutcome]) =>
          leftID.localeCompare(rightID) || leftOutcome.localeCompare(rightOutcome),
      ),
  }).toStrictEqual({
    digs: ['private trench'],
    bedHasPrivateResult: true,
    ridgeHasPrivateResult: false,
    turns: [
      ['bed', 'finished'],
      ['ridge', 'finished'],
      ['ridge', 'interrupted'],
    ],
  });
});

test('it keeps a draft running when a peer has used the last wake', async () => {
  const ctx = await setupTest({ slots: 2, wakeLimit: 1 });

  await ctx.openPlot('ridge');

  ctx.script({ text: 'Inlet checked.' });

  await ctx.postTo({
    inboxIDs: ['ridge'],
    words: 'Check the inlet.',
    author: { kind: 'peer', inboxID: 'inlet' },
  });

  await ctx.settle();

  const draft = ctx.scriptHeld({ text: 'The soil is firm.' });

  await ctx.say('Check the soil.');

  await draft.entered;

  const written = await ctx.postTo({
    inboxIDs: ['bed'],
    words: 'Try the gravel.',
    author: { kind: 'peer', inboxID: 'ridge' },
  });

  draft.release();

  await ctx.settle();

  expect({
    deliveries: written.deliveries,
    log: await ctx.readLog(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    deliveries: [
      {
        inboxID: 'bed',
        delivered: {
          kind: 'accepted',
          messageID: expect.any(String),
          wakes: false,
          wakeLimitReached: true,
        },
      },
    ],
    log: ['said: Inlet checked.', 'turn finished', 'said: The soil is firm.', 'turn finished'],
    requests: 2,
  });
});

test('it recovers the opening audience after a crash and captures it afresh on the next turn', async () => {
  const audience = { ids: ['membership-fern', 'membership-juniper'] };

  const replies: { readonly audience?: readonly string[] | undefined; readonly text: string }[] =
    [];

  const ctx = await setupTest({
    readAudience: () => audience.ids,
    onReply: (reply) => {
      replies.push({ audience: reply.audienceMembershipIDs, text: reply.text });
    },
  });

  const draft = ctx.scriptHeld({ text: 'The canopy looks healthy.' });

  await ctx.say('Check the canopy.');

  await draft.entered;

  audience.ids = ['membership-fern', 'membership-rowan'];

  ctx.script({ text: 'The canopy looks healthy.' });

  await ctx.crashNow();
  await ctx.settle();

  ctx.script({ text: 'The saplings look healthy too.' });

  await ctx.say('Check the saplings.');
  await ctx.settle();

  expect(replies).toStrictEqual([
    { audience: ['membership-fern', 'membership-juniper'], text: 'The canopy looks healthy.' },
    { audience: ['membership-fern', 'membership-rowan'], text: 'The saplings look healthy too.' },
  ]);
});

test('it takes messages for a changed membership on a fresh turn after an active tool finishes', async () => {
  const audience = { ids: ['membership-elm', 'membership-alder'] };

  const ctx = await setupTest({ readAudience: () => audience.ids });

  const digging = Promise.withResolvers<void>();
  const finishDig = Promise.withResolvers<void>();

  ctx.hooks.digging = async () => {
    digging.resolve();

    await finishDig.promise;
  };

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'The south bed is ready.' },
    { text: 'I can check the west bed next.' },
  );

  await ctx.say('Dig the south bed.');

  await digging.promise;

  audience.ids = ['membership-elm', 'membership-cypress'];

  await ctx.postTo({
    inboxIDs: ['bed'],
    words: 'Check the west bed after that.',
    author: { kind: 'peer', inboxID: 'ridge' },
  });

  finishDig.resolve();

  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    inputs: records.flatMap((record) =>
      record.kind === 'input'
        ? [{ turnID: record.turnID, audience: record.audienceMembershipIDs }]
        : [],
    ),
    distinctTurns: new Set(ctx.turnEnds.map((end) => end.turnID)).size,
    postInRequests: ctx.requests.map(ctx.isFor('Check the west bed after that.')),
    digs: ctx.dug,
  }).toStrictEqual({
    inputs: [
      { turnID: expect.any(String), audience: ['membership-elm', 'membership-alder'] },
      { turnID: expect.any(String), audience: ['membership-elm', 'membership-cypress'] },
    ],
    distinctTurns: 2,
    postInRequests: [false, false, true],
    digs: ['south'],
  });
});

test('it closes only the revoked inbox draft in the transaction that stops its cause', async () => {
  const ctx = await setupTest({ slots: 2 });

  await ctx.openPlot('ridge');

  const ridge = ctx.scriptHeld({ text: 'Unfinished ridge draft.' });
  const bed = ctx.scriptHeld({ text: 'The seedlings have sprouted.' });

  await ctx.sayTo('ridge', 'Check the ridge.');

  await ridge.entered;

  await ctx.sayTo('bed', 'Check the seedlings.');

  await bed.entered;

  await ctx.stopPlot('ridge');

  const stopped = await ctx.readTurnState('ridge');
  const other = await ctx.readTurnState('bed');

  bed.release();

  await ctx.settle();

  expect({ stopped, other, log: await ctx.readLog(), priced: ctx.priced.length }).toStrictEqual({
    stopped: 'interrupted',
    other: 'asking',
    log: ['said: The seedlings have sprouted.', 'turn finished'],
    priced: 2,
  });
});

test.each([
  { reset: false, expectedWake: false },
  { reset: true, expectedWake: true },
])(
  'it keeps the highest peer count across a restart with a human reset of $reset',
  async (scenario) => {
    const ctx = await setupTest({ slots: 2, wakeLimit: 3 });

    await ctx.openPlot('relay');
    await ctx.openPlot('ridge');

    ctx.script({ text: 'Relay checked.' }, { text: 'Ridge checked.' }, { text: 'Beds checked.' });

    await ctx.postTo({
      inboxIDs: ['relay'],
      words: 'Check the relay.',
      author: { kind: 'peer', inboxID: 'inlet' },
    });

    await ctx.settle();

    await ctx.postTo({
      inboxIDs: ['ridge'],
      words: 'Check the ridge.',
      author: { kind: 'peer', inboxID: 'relay' },
    });

    await ctx.settle();
    await ctx.pause();

    await ctx.postTo({
      inboxIDs: ['bed'],
      words: 'The inlet is clear.',
      author: { kind: 'peer', inboxID: 'inlet' },
    });

    await ctx.postTo({
      inboxIDs: ['bed'],
      words: 'The ridge is slippery.',
      author: { kind: 'peer', inboxID: 'ridge' },
    });

    const reset = scenario.reset
      ? ctx.postTo({
          inboxIDs: ['bed'],
          words: 'I can check the ridge.',
          author: { kind: 'owner' },
        })
      : Promise.resolve();

    await reset;

    await ctx.resume();
    await ctx.settle();
    await ctx.restart();

    ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

    const written = await ctx.postTo({
      inboxIDs: ['ridge'],
      words: 'Check once more.',
      author: { kind: 'peer', inboxID: 'bed' },
    });

    await ctx.settle();

    expect({
      deliveries: written.deliveries,
      log: await ctx.readLog(),
      requests: ctx.requests.length,
    }).toStrictEqual({
      deliveries: [
        {
          inboxID: 'ridge',
          delivered: {
            kind: 'accepted',
            messageID: expect.any(String),
            wakes: scenario.expectedWake,
            ...(scenario.expectedWake ? {} : { wakeLimitReached: true }),
          },
        },
      ],
      log: [
        'said: Relay checked.',
        'turn finished',
        'said: Ridge checked.',
        'turn finished',
        'said: Beds checked.',
        'turn finished',
        ...(scenario.expectedWake ? ['turn finished'] : []),
      ],
      requests: scenario.expectedWake ? 4 : 3,
    });
  },
);

test('it ends the turn of a thread with a run once the feature says its limit is reached', async () => {
  const ctx = await setupTest({ onRequestEnded: () => 'limit' });

  ctx.script({ text: 'Digging.', toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  await ctx.plant('peas');
  await ctx.sayTo('peas', 'Dig.');
  await ctx.settle();

  expect({ dug: ctx.dug, log: await ctx.readLog() }).toStrictEqual({
    dug: [],
    log: ['said: Digging.', 'turn limit'],
  });
});

test('it wakes an idle thread, which may end the turn with nothing said', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 1000, renderText: () => 'It is quiet.' },
  });

  ctx.script({ text: 'Hello.' }, { toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(1000);

  await ctx.settle();

  expect({ last: ctx.readWords(1).at(-1), log: await ctx.readLog() }).toStrictEqual({
    last: expect.stringContaining('\nIt is quiet.\n'),
    log: ['said: Hello.', 'turn finished', 'turn finished'],
  });
});

test('it keeps the turn’s action state when a message goes during a retry', async () => {
  const ctx = await setupTest();

  const dig = { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] };

  ctx.script(
    dig,
    { fail: { error: 'overloaded', detail: 'busy' } },
    { text: 'Dug.' },
    dig,
    { text: 'Lost.', gate: new Promise(() => {}) },
    { text: 'Again.' },
  );

  const first = await ctx.say('Dig the north bed.');

  await ctx.settle();
  await ctx.restart();

  ctx.clock.advance(300_000);

  await ctx.settle();
  await ctx.say('And again.');
  await ctx.settle();

  void ctx.forgetAndCrash(first);

  await ctx.waitForStart();

  const words = [...ctx.readWords(2), ...ctx.readWords(5)].join('\n');

  expect({
    count: ctx.requests.length,
    hasState: words.includes('<system-message type="task-state" '),
  }).toStrictEqual({ count: 6, hasState: true });
});

test('it reads only the unfinished turn for live status', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'It rained.' });

  await ctx.say('How was yesterday?');
  await ctx.settle();

  const finished = await ctx.readRecords();

  const boundary = finished.at(-1)?.seq;
  const statements = ctx.recordStatements();

  const closed = await ctx.readOpenTurnID();
  const retry = await ctx.readRetry();

  const reads = statements.filter(
    (statement) =>
      statement.sql.includes('from "agent_records"') && statement.sql.startsWith('select *'),
  );

  expect(reads.map((statement) => statement.parameters)).toStrictEqual([
    ['bed', boundary],
    ['bed', boundary],
  ]);

  expect(retry).toBeNull();
  expect(closed).toBeNull();

  ctx.model.isSet = false;

  await ctx.say('How about today?');
  await ctx.settle();

  const records = await ctx.readRecords();

  const input = records.findLast((record) => record.kind === 'input');

  const opened = await ctx.readOpenTurnID();

  expect(opened).toBe(input?.turnID ?? '');
});

test('#readRetry gives why a turn waits for its model and when it tries again, after a restart too', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'Hello.' });

  const before = await ctx.readRetry();

  await ctx.say('Hi.');
  await ctx.settle();

  const waiting = await ctx.readRetry();

  await ctx.restart();

  const restarted = await ctx.readRetry();

  ctx.clock.advance(300_000);

  await ctx.settle();

  const after = await ctx.readRetry();

  const wait = { reason: 'overloaded' as const, nextAtMs: 30_000 };

  expect({
    reads: [before, waiting, restarted, after],
    updates: ctx.updates.filter((update) => update.kind.startsWith('retry')),
  }).toStrictEqual({
    reads: [null, wait, wait, null],
    updates: [
      { kind: 'retry-wait', threadID: 'bed', turnID: expect.any(String), ...wait },
      { kind: 'retry-wait-ended', threadID: 'bed', turnID: expect.any(String) },
    ],
  });
});

test('it keeps what you say and waits for a model, on a nixie that runs none', async () => {
  const ctx = await setupTest({ runsNoModel: true });

  await ctx.say('Hi.');
  await ctx.settle();

  expect({ waitsFor: ctx.readModelWait(), requests: ctx.requests }).toStrictEqual({
    waitsFor: { kind: 'model', provider: null, text: 'This nixie runs no model.' },
    requests: [],
  });
});

test('it keeps no model wait when the thread ends during model selection', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  await ctx.plant('orchard');

  ctx.model.waitsFor = { kind: 'sandbox-host' };

  ctx.hooks.choosing = () => {
    entered.resolve();

    return held.promise;
  };

  await ctx.sayTo('orchard', 'Check the harvest.');

  await entered.promise;

  const stopping = ctx.stopRun('orchard');

  held.resolve();

  await stopping;

  await ctx.settle();

  expect(ctx.readModelWait('orchard')).toBeNull();
});

test('it releases a model wait when the one-off thread ends', async () => {
  const ctx = await setupTest();

  await ctx.plant('orchard');

  ctx.model.waitsFor = { kind: 'sandbox-host' };

  await ctx.sayTo('orchard', 'Check the fruit.');
  await ctx.settle();

  expect(ctx.readModelWait('orchard')).toStrictEqual({ kind: 'sandbox-host' });

  await ctx.stopRun('orchard');

  expect(ctx.readModelWait('orchard')).toBeNull();
});

test('#readModelWait gives what a turn waits for in place of its retry, and nothing once it goes on', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'Hello.' });

  const before = ctx.readModelWait();

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.model.waitsFor = { kind: 'sandbox-host' };

  ctx.clock.advance(300_000);

  await ctx.settle();

  ctx.clock.advance(60_000);

  await ctx.settle();

  const waiting = ctx.readModelWait();

  ctx.model.waitsFor = null;

  ctx.clock.advance(60_000);

  await ctx.settle();

  const about = { threadID: 'bed', turnID: expect.any(String) };

  expect({
    waits: [before, waiting, ctx.readModelWait()],
    updates: ctx.updates.filter((update) => update.kind.includes('wait')),
  }).toStrictEqual({
    waits: [null, { kind: 'sandbox-host' }, null],
    updates: [
      { kind: 'retry-wait', ...about, reason: 'overloaded', nextAtMs: 30_000 },
      { kind: 'model-wait', ...about, waitsFor: { kind: 'sandbox-host' } },
      { kind: 'retry-wait-ended', ...about },
    ],
  });
});

test('#healthCheck is not ready from the first refused credential, a restart included, until the model answers again', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } }, { text: 'Hello.' });

  const before = await ctx.checkHealth();

  await ctx.say('Hi.');
  await ctx.settle();

  const refused = await ctx.checkHealth();

  await ctx.restart();

  const restarted = await ctx.checkHealth();

  await ctx.connect('greenhouse');
  await ctx.settle();

  // A restarted turn looks for its model again within a minute.
  ctx.clock.advance(60_000);

  await ctx.settle();

  const notReady = {
    isReady: false,
    reason:
      "The conversation's last model request failed, the last because the provider refused the credential.",
  };

  expect({ before, refused, restarted, after: await ctx.checkHealth() }).toStrictEqual({
    before: { isReady: true },
    refused: notReady,
    restarted: notReady,
    after: { isReady: true },
  });
});

test('#healthCheck is not ready from the third failure in a row of a turn that still tries again, a restart included, until the model answers', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the reply was a 529' } },
    { fail: { error: 'overloaded', detail: 'the reply was a 529' } },
    { fail: { error: 'server_error', detail: 'the reply was a 500' } },
    { text: 'Hello.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  const second = await ctx.checkHealth();

  ctx.clock.advance(300_000);

  await ctx.settle();

  const third = await ctx.checkHealth();

  await ctx.restart();

  const restarted = await ctx.checkHealth();

  ctx.clock.advance(300_000);

  await ctx.settle();

  const notReady = {
    isReady: false,
    reason: "The conversation's last 3 model requests failed, the last with server_error.",
  };

  expect({ second, third, restarted, after: await ctx.checkHealth() }).toStrictEqual({
    second: { isReady: true },
    third: notReady,
    restarted: notReady,
    after: { isReady: true },
  });
});

test('#healthCheck stays ready when a task gives up after its failures', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the reply was a 529' } },
    { fail: { error: 'overloaded', detail: 'the reply was a 529' } },
    { fail: { error: 'overloaded', detail: 'the reply was a 529' } },
  );

  await ctx.plant('prices');
  await ctx.sayTo('prices', 'Read the price list.');
  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  expect({
    ends: ctx.turnEnds.map((end) => end.outcome),
    health: await ctx.checkHealth(),
  }).toStrictEqual({ ends: ['failed'], health: { isReady: true } });
});

test('it reads context for a message that joins the turn, from the words of that message alone', async () => {
  const queries: string[] = [];

  const ctx = await setupTest({
    readContext: () => [
      (query) => {
        queries.push(query.text);

        return Promise.resolve([{ title: 'Garden', text: `On ${query.text}` }]);
      },
    ],
  });

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

  ctx.hooks.digging = async () => {
    await ctx.say('Mind the peas.');
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({ queries, words: ctx.readWords(1).slice(-2) }).toStrictEqual({
    queries: ['Dig the north bed.', 'Mind the peas.'],
    words: [
      expect.stringContaining('On Mind the peas.'),
      expect.stringContaining('\nMind the peas.\n'),
    ],
  });
});

test('it reads context for a message that cuts the wait before a retry', async () => {
  const ctx = await setupTest({
    readContext: () => [
      (query) => Promise.resolve([{ title: 'Garden', text: `On ${query.text}` }]),
    ],
  });

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Mind the peas.');
  await ctx.settle();

  expect(ctx.readWords(1).slice(-2)).toStrictEqual([
    expect.stringContaining('On Mind the peas.'),
    expect.stringContaining('\nMind the peas.\n'),
  ]);
});

test('it reads context as the thread, with a key of its own for each read', async () => {
  const ctx = await setupTest({
    readContext: () => [
      async (query) => {
        const looked = await query.act('garden.look', {});
        const refused = await query.act('garden.dig', { bed: 'north' });

        return [
          {
            title: 'Garden',
            text: `${looked.kind === 'done' ? String(looked.value) : looked.kind} ${refused.kind}`,
          },
        ];
      },
    ],
  });

  ctx.script(
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'They are up.' },
  );

  await ctx.say('How are the beans?');
  await ctx.settle();

  expect(ctx.readWords(1)).toStrictEqual([
    expect.stringContaining('## Garden\n\nThe beans are up, on look 2. unreachable'),
    expect.stringContaining('How are the beans?'),
  ]);
});
