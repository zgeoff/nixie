import { expect, test } from 'bun:test';
import type { ModelRequest } from '../../types.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/start-garden.ts';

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
              .map((block) => (block.type === 'call' ? `(${block.name})` : block.text))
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

test('it runs a tool use and offers the model no operation of a context source', async () => {
  const ctx = await setupTest();

  ctx.script({ calls: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect({
    tools: ctx.requests[0]?.tools.map((tool) => tool.name),
    dug: ctx.dug,
    result: ctx.requests[1]?.messages.at(-1),
  }).toStrictEqual({
    tools: ['garden_dig'],
    dug: ['north'],
    result: {
      role: 'result',
      callID: 'call-1',
      name: 'garden_dig',
      isError: false,
      text: 'The north bed is dug.',
    },
  });
});

test('it never runs a use again that a crash cut inside its action, and the model reads that nobody knows', async () => {
  const ctx = await setupTest();

  ctx.script(
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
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
      callID: 'call-1',
      name: 'garden_dig',
      isError: true,
      text: 'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    },
    log: ['said: I will look.', 'turn finished'],
  });
});

test('it gives the model the real result of an action that a crash cut off before it was kept', async () => {
  const ctx = await setupTest();

  ctx.script({ calls: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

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
        /^<system-message type="task-state" [^>]+>\nThis is where the task stands in nixie’s records, which a summary may have lost\.\nActions:\n- action act_\w+ \(garden\.dig\): done\n<\/system-message [^>]+>$/u,
      ),
    ],
  });
});

test('it tells a turn once where its actions stand when a second crash cuts the request that read it', async () => {
  const ctx = await setupTest();

  ctx.script(
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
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
      ctx.readWords(index).filter((words) => words.includes('where the task stands')).length,
  );

  expect(counts).toStrictEqual([0, 1, 1]);
});

test('it tells a cut turn of a proposal that the user approved, beside the action it became', async () => {
  const ctx = await setupTest({ asks: ['garden.dig'] });

  ctx.script(
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Lost.', gate: new Promise(() => {}) },
    { text: 'Dug.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.approve();

  void ctx.crash();

  await ctx.waitForStart();

  const state = ctx.readWords(2).find((words) => words.includes('where the task stands'));

  expect(state?.split('\n').slice(2, -1)).toStrictEqual([
    'Proposals:',
    expect.stringMatching(/^- proposal \w+ \(action\): approved by Robin$/u),
    'Actions:',
    expect.stringMatching(/^- action act_\w+ \(garden\.dig\): done$/u),
  ]);
});

test('it words a message with the name of an operation that the thread may not run', async () => {
  const ctx = await setupTest();

  const found: (string | undefined)[] = [];

  ctx.script({ text: 'Hello.' });

  ctx.hooks.reading = (reader) => {
    found.push(reader.findOperation('kernel.questions')?.operation);

    return Promise.resolve();
  };

  await ctx.say('Hi.');
  await ctx.settle();

  expect({ found, tools: ctx.requests[0]?.tools.map((tool) => tool.name) }).toStrictEqual({
    found: ['kernel.questions'],
    tools: ['garden_dig'],
  });
});

test('it only looks up a cut use once the user has ended the turn, and says so when it never ran', async () => {
  const ctx = await setupTest();

  ctx.script(
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { calls: [{ name: 'garden_dig', input: { bed: 'south' } }] },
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
    results: ['The north bed is dug.', 'This call did not run: the owner interrupted the turn.'],
  });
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

test('it runs both uses of a turn whose answers give their calls one ID, and each hears its own result', async () => {
  const ctx = await setupTest();

  ctx.script(
    { calls: [{ id: 'call-1', name: 'garden_dig', input: { bed: 'north' } }] },
    { calls: [{ id: 'call-1', name: 'garden_dig', input: { bed: 'south' } }] },
    { text: 'Both dug.' },
  );

  await ctx.say('Dig both beds.');
  await ctx.settle();

  expect({ dug: ctx.dug, words: ctx.readWords(2).slice(1) }).toStrictEqual({
    dug: ['north', 'south'],
    words: ['(garden_dig)', 'The north bed is dug.', '(garden_dig)', 'The south bed is dug.'],
  });
});

test('it gives a message sent during a turn to the next request, after the result of the call that ran', async () => {
  const ctx = await setupTest();

  ctx.script({ calls: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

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
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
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
      'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
      expect.stringContaining('Well?'),
    ],
  });
});

test('it never starts an action that the user interrupted before it began', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ calls: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'I see.' });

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
    result: 'This call did not run: the owner interrupted the turn.',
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

test('it ends the turn of a thread with a run once the feature says its limit is reached', async () => {
  const ctx = await setupTest({ onRequestEnded: () => 'limit' });

  ctx.script({ text: 'Digging.', calls: [{ name: 'garden_dig', input: { bed: 'north' } }] });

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

  ctx.script({ text: 'Hello.' }, { calls: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(1000);

  await ctx.settle();

  expect({ last: ctx.readWords(1).at(-1), log: await ctx.readLog() }).toStrictEqual({
    last: 'It is quiet.',
    log: ['said: Hello.', 'turn finished', 'turn finished'],
  });
});

test('it tells no turn where its actions stand that only waited to retry, or that a rebuilt transcript opens', async () => {
  const ctx = await setupTest();

  const dig = { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] };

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
    hasState: words.includes('where the task stands'),
  }).toStrictEqual({ count: 6, hasState: false });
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

test('it reads context for a message that joins the turn, from the words of that message alone', async () => {
  const queries: string[] = [];

  const ctx = await setupTest({
    readContext: () => [
      (query) => {
        queries.push(query.text);

        return Promise.resolve([{ title: 'Garden', text: `On ${query.text}`, sources: [] }]);
      },
    ],
  });

  ctx.script({ calls: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Done.' });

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
      (query) => Promise.resolve([{ title: 'Garden', text: `On ${query.text}`, sources: [] }]),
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
            sources: [],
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
    expect.stringContaining('Your context was rebuilt'),
    expect.stringContaining('## Garden\n\nThe beans are up. unreachable'),
    expect.stringContaining('How are the beans?'),
  ]);
});
