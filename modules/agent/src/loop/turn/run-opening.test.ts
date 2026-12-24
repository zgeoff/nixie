import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden({
    // Says why the transcript opened and on which model, as a status source does.
    readContext: () => [
      (query) => {
        const text = `${String(query.opening)} on ${String(query.model)}`;
        const line = { title: 'Status', text, sources: [], isStatus: true } as const;
        const lines = query.opening === null ? [] : [line];

        return Promise.resolve(lines);
      },
    ],
    ...options,
  });

  return {
    ...garden,

    // What leads each request: its prompt, whether it offers the planting tool, and its status lines.
    readLeads: () =>
      garden.requests.map((request) => {
        const [first] = request.messages;
        const text = first?.role === 'user' ? first.text : '';

        return {
          system: request.system,
          plants: request.tools.some((tool) => tool.name === 'garden_plant'),
          status: /^<system-message type="status"[^>]*>\n(?<lines>[^<]*)\n</u.exec(text)?.groups?.[
            'lines'
          ],
        };
      }),

    // The type of each system message that a request holds, in order.
    readTypes: (index: number) =>
      (garden.requests[index]?.messages ?? []).flatMap((message) =>
        message.role === 'user'
          ? [...message.text.matchAll(/^<system-message type="(?<type>[a-z-]+)"/gmu)].map(
              (found) => found.groups?.['type'],
            )
          : [],
      ),
  };
}

test('it leads every request of a transcript with the status lines it opened with', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(3_600_000);

  await ctx.say('Are you there?');
  await ctx.settle();

  expect({
    second: [...(ctx.requests[1]?.messages.slice(0, 2) ?? [])],
    status: ctx.readLeads().map((lead) => lead.status),
  }).toStrictEqual({
    second: [...(ctx.requests[0]?.messages ?? [])],
    status: ['- first on greenhouse-1', '- first on greenhouse-1'],
  });
});

test('it opens a new transcript for a changed prompt at the start of the next turn, and not during a turn', async () => {
  const ctx = await setupTest();

  ctx.hooks.digging = () => {
    ctx.hooks.persona = 'You tend an orchard.';

    return Promise.resolve();
  };

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
    { text: 'Plums.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.say('What grows here?');
  await ctx.settle();

  const [first, second, third] = ctx.requests;

  expect({
    leads: ctx.readLeads(),
    isKept: first?.cacheKey === second?.cacheKey,
    isMoved: third?.cacheKey !== second?.cacheKey,
  }).toStrictEqual({
    leads: [
      { system: 'You tend a garden.', plants: false, status: '- first on greenhouse-1' },
      { system: 'You tend a garden.', plants: false, status: '- first on greenhouse-1' },
      { system: 'You tend an orchard.', plants: false, status: '- definitions on greenhouse-1' },
    ],
    isKept: true,
    isMoved: true,
  });
});

test('it opens one transcript in each turn for a prompt that differs on each read', async () => {
  const ctx = await setupTest();

  const reads = { count: 0 };

  Object.defineProperty(ctx.hooks, 'persona', {
    get: () => {
      reads.count += 1;

      return `You tend garden ${String(reads.count)}.`;
    },
  });

  ctx.script({ text: 'Hello.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Are you there?');
  await ctx.settle();

  const kinds = await ctx.readRecordKinds();

  expect({
    openings: kinds.filter((kind) => kind === 'opened' || kind === 'renewed'),
    ends: ctx.turnEnds.map((end) => end.outcome),
    status: ctx.readLeads().map((lead) => lead.status),
  }).toStrictEqual({
    openings: ['opened', 'renewed', 'opened'],
    ends: ['finished', 'finished'],
    status: ['- first on greenhouse-1', '- definitions on greenhouse-1'],
  });
});

test('it opens a new transcript for a changed model at the start of the next turn', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.model.name = 'greenhouse-2';

  await ctx.say('Are you there?');
  await ctx.settle();

  expect(ctx.readLeads().map((lead) => lead.status)).toStrictEqual([
    '- first on greenhouse-1',
    '- model on greenhouse-2',
  ]);
});

test('it says that a fresh start opened the transcript', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Are you there?');
  await ctx.settle();

  expect(ctx.readLeads().map((lead) => lead.status)).toStrictEqual([
    '- first on greenhouse-1',
    '- fresh on greenhouse-1',
  ]);
});

test('it keeps the opening of a transcript that a quiet wake opened, and gives the next turn its context again', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 5000, renderText: () => 'The clock.' },
    readContext: () => [
      (query) => {
        const isGiven = query.givenItems.includes('beds:north@1');
        const status = { title: 'Status', text: String(query.opening), sources: [] };

        const bed = {
          title: 'Beds',
          text: 'North is dug.',
          sources: [],
          shownItems: ['beds:north@1'],
        };

        const blocks = [
          ...(query.opening === null ? [] : [{ ...status, isStatus: true as const }]),
          ...(isGiven ? [] : [bed]),
        ];

        return Promise.resolve(blocks);
      },
    ],
  });

  ctx.script(
    { text: 'Hello.' },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
    { text: 'Still here.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.startFresh();

  ctx.clock.advance(5000);

  await ctx.settle();
  await ctx.say('Are you there?');
  await ctx.settle();

  expect(ctx.requests[2]?.messages).toStrictEqual([
    { role: 'user', text: expect.stringContaining('\n- fresh\n') },
    { role: 'user', text: expect.stringContaining('North is dug.') },
    { role: 'user', text: expect.stringContaining('Are you there?') },
  ]);
});

test('it keeps the prompt and tools through a summary, and takes the changed ones in the next turn', async () => {
  const ctx = await setupTest();

  ctx.script({
    text: 'Noted.',
    usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
  });

  await ctx.say('The beans are up.');
  await ctx.settle();

  const summary = ctx.scriptHeld({ text: 'The beans are up.' });

  ctx.script({ text: 'Water them.' }, { text: 'Plums.' });

  await ctx.say('What now?');

  await summary.entered;

  ctx.hooks.persona = 'You tend an orchard.';

  summary.release();

  await ctx.settle();
  await ctx.say('What grows here?');
  await ctx.settle();

  expect(ctx.readLeads().slice(1)).toStrictEqual([
    { system: 'You tend a garden.', plants: false, status: '- first on greenhouse-1' },
    { system: 'You tend a garden.', plants: false, status: '- compaction on greenhouse-1' },
    { system: 'You tend an orchard.', plants: false, status: '- definitions on greenhouse-1' },
  ]);
});

test('it keeps the prompt and tools through a rebuild in the middle of a turn', async () => {
  const ctx = await setupTest();

  const refused = ctx.scriptHeld({ fail: { error: 'overflow', detail: 'prompt is too long' } });

  ctx.script({ text: 'Water them.' });

  await ctx.say('What now?');

  await refused.entered;

  ctx.hooks.persona = 'You tend an orchard.';

  refused.release();

  await ctx.settle();

  expect(ctx.readLeads()).toStrictEqual([
    { system: 'You tend a garden.', plants: false, status: '- first on greenhouse-1' },
    { system: 'You tend a garden.', plants: false, status: '- overflow on greenhouse-1' },
  ]);
});

test('it still names what the kept prompt quotes after a rebuild in the middle of a turn', async () => {
  const ctx = await setupTest();
  const gate = await ctx.openGate();

  ctx.hooks.persona = 'The gate code is 4417.';
  ctx.hooks.promptSources = [gate];

  const refused = ctx.scriptHeld({ fail: { error: 'overflow', detail: 'prompt is too long' } });

  ctx.script({ text: 'Water them.' }, { text: 'Plums.' });

  await ctx.say('What now?');

  await refused.entered;

  ctx.hooks.persona = 'You tend an orchard.';
  ctx.hooks.promptSources = [];

  refused.release();

  await ctx.settle();

  const before = await ctx.readRecordTexts();

  await ctx.forgetSubject(gate);

  const after = await ctx.readRecordTexts();

  expect({
    systems: ctx.requests.map((request) => request.system),
    before: before.filter((text) => text.includes('4417')).length,
    after: after.filter((text) => text.includes('4417')).length,
  }).toStrictEqual({
    systems: ['The gate code is 4417.', 'The gate code is 4417.'],
    before: 2,
    after: 0,
  });
});

test('it renders the prompt of now once the prompt of the turn is forgotten, and brings back no older one', async () => {
  const ctx = await setupTest();
  const gate = await ctx.openGate();

  ctx.hooks.persona = 'Use a copper tray.';

  ctx.script({ text: 'Ready.' });

  await ctx.say('Start.');
  await ctx.settle();

  ctx.hooks.persona = 'Use the amber crate.';
  ctx.hooks.promptSources = [gate];

  const held = ctx.scriptHeld({ text: 'Done.' });

  ctx.script({ text: 'Ready again.' });

  await ctx.say('Go on.');

  await held.entered;

  ctx.hooks.persona = 'Use a canvas bag.';
  ctx.hooks.promptSources = [];

  await ctx.forgetSubject(gate);

  held.release();

  await ctx.settle();

  expect(ctx.requests.map((request) => request.system)).toStrictEqual([
    'Use a copper tray.',
    'Use the amber crate.',
    'Use a canvas bag.',
  ]);
});

test('it keeps no prompt in the middle of a turn whose opening says nothing of what it quotes', async () => {
  const ctx = await setupTest();

  const refused = ctx.scriptHeld({ fail: { error: 'overflow', detail: 'prompt is too long' } });

  ctx.script({ text: 'Water them.' });

  await ctx.say('What now?');

  await refused.entered;

  // An opening as a version before sources wrote it.
  await ctx.appendRecord({
    kind: 'agent.opened',
    clear: {
      reason: 'first',
      digest: 'd-1',
      model: 'greenhouse-1',
      provider: 'greenhouse',
      carried: [],
      zone: 'UTC',
    },
    payload: { system: 'The gate code is 4417.', tools: [], status: [], groups: [] },
  });

  refused.release();

  await ctx.settle();

  expect(ctx.requests.map((request) => request.system)).toStrictEqual([
    'You tend a garden.',
    'You tend a garden.',
  ]);
});

test('it keeps no prompt whose source is forgotten before the transcript opens', async () => {
  const reading = { hook: () => Promise.resolve() };

  const ctx = await setupTest({
    readContext: () => [
      async () => {
        await reading.hook();

        return [];
      },
    ],
  });

  const gate = await ctx.openGate();

  ctx.hooks.persona = 'The gate code is 4417.';
  ctx.hooks.promptSources = [gate];

  // The step has rendered the prompt by the time it reads the context.
  reading.hook = async () => {
    reading.hook = () => Promise.resolve();
    ctx.hooks.persona = 'You tend a garden.';
    ctx.hooks.promptSources = [];

    await ctx.forgetSubject(gate);
  };

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const texts = await ctx.readRecordTexts();

  expect({
    systems: ctx.requests.map((request) => request.system),
    quoting: texts.filter((text) => text.includes('4417')),
  }).toStrictEqual({ systems: ['You tend a garden.'], quoting: [] });
});

test('it offers a tool that a restart added in the next transcript', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'I can plant now.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.restart({ hasPlanting: true });
  await ctx.say('What can you do?');
  await ctx.settle();

  expect(ctx.readLeads().map((lead) => [lead.plants, lead.status])).toStrictEqual([
    [false, '- first on greenhouse-1'],
    [true, '- definitions on greenhouse-1'],
  ]);
});

test('it refuses a use of a tool that has gone, though the transcript still lists it', async () => {
  const ctx = await setupTest({ hasPlanting: true });

  const asked = ctx.scriptHeld({ toolUses: [{ name: 'garden_plant', input: { bed: 'north' } }] });

  ctx.script({ text: "I can't plant any more." });

  await ctx.say('Plant the north bed.');

  await asked.entered;

  // The step reads the model again once the answer is kept, before it runs the tool use.
  ctx.hooks.choosing = () => {
    delete ctx.hooks.choosing;

    return ctx.crash({ hasPlanting: false });
  };

  asked.release();

  await waitFor(() => {
    expect(ctx.hooks.choosing).toBeUndefined();
  });

  await ctx.waitForStart();

  expect({
    plants: ctx.readLeads().map((lead) => lead.plants),
    result: ctx.requests[1]?.messages.findLast((message) => message.role === 'result'),
  }).toStrictEqual({
    plants: [true, true],
    result: {
      role: 'result',
      toolUseID: 'call-1',
      name: 'garden_plant',
      isError: true,
      text: 'You have no tool named garden_plant.',
    },
  });
});

test('it sends one opening after a crash that follows it', async () => {
  const ctx = await setupTest();

  // The step reads the model again once the opening is kept.
  ctx.hooks.choosing = () => {
    ctx.hooks.choosing = () => {
      delete ctx.hooks.choosing;

      return ctx.crash();
    };

    return Promise.resolve();
  };

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.waitForStart();

  const kinds = await ctx.readRecordKinds();

  expect({ kinds, status: ctx.readLeads().map((lead) => lead.status) }).toStrictEqual({
    kinds: ['news', 'input', 'opened', 'context', 'request-started', 'message', 'turn-ended'],
    status: ['- first on greenhouse-1'],
  });
});

test.each([
  { name: 'before a request', inputTokens: 10 },
  { name: 'before a summary', inputTokens: 170_000 },
])(
  'it rebuilds a transcript whose opening holds no prompt that opens, with its status lines, $name',
  async (row) => {
    const ctx = await setupTest();

    ctx.script(
      {
        text: 'Hello.',
        usage: {
          inputTokens: row.inputTokens,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 10,
        },
      },
      { text: 'Still here.' },
    );

    await ctx.say('Hi.');
    await ctx.settle();

    const records = await ctx.readRecords();

    const opened = records.find((record) => record.kind === 'opened');

    invariant(opened?.kind === 'opened', 'the first turn opened a transcript');

    await ctx.appendRecord({
      kind: 'agent.opened',
      clear: {
        reason: 'first',
        digest: opened.digest,
        model: opened.model,
        provider: opened.provider,
        carried: [...opened.carried],
        zone: opened.zone,
      },
      payload: {},
    });

    await ctx.say('Are you there?');
    await ctx.settle();

    expect({
      status: ctx.readLeads().map((lead) => lead.status),
      isMoved: ctx.requests[1]?.cacheKey !== ctx.requests[0]?.cacheKey,
    }).toStrictEqual({
      status: ['- first on greenhouse-1', '- definitions on greenhouse-1'],
      isMoved: true,
    });
  },
);

test('it puts a block that opens a transcript after the status lines and before the recent messages, and any other beside its turn', async () => {
  const ctx = await setupTest({
    readContext: () => [
      (query) =>
        Promise.resolve([
          { title: 'Status', text: 'Open.', sources: [], isStatus: true },
          { title: 'Rules', text: 'Shut the gate.', sources: [], opensAs: 'garden-rules' },
          { title: 'Beds', text: `North, for ${query.text}`, sources: [] },
        ]),
    ],
  });

  ctx.script({ text: 'Hello.' }, { text: 'Plums.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.hooks.persona = 'You tend an orchard.';

  await ctx.say('What grows here?');
  await ctx.settle();

  expect([ctx.readTypes(0), ctx.readTypes(1)]).toStrictEqual([
    ['status', 'garden-rules', 'context'],
    ['status', 'garden-rules', 'recent-turns', 'context'],
  ]);
});

test('it puts a block that opens a transcript before the summary', async () => {
  const ctx = await setupTest({
    readContext: () => [
      () =>
        Promise.resolve([
          { title: 'Rules', text: 'Shut the gate.', sources: [], opensAs: 'garden-rules' },
        ]),
    ],
  });

  ctx.script(
    {
      text: 'Noted.',
      usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'The beans are up.' },
    { text: 'Water them.' },
  );

  await ctx.say('The beans are up.');
  await ctx.settle();
  await ctx.say('What now?');
  await ctx.settle();

  expect(ctx.readTypes(2).slice(0, 2)).toStrictEqual(['garden-rules', 'summary']);
});

test('it shows a block that opens a transcript with its title when a later turn reads it', async () => {
  const ctx = await setupTest({
    readContext: () => [
      () =>
        Promise.resolve([
          { title: 'Rules', text: 'Shut the gate.', sources: [], opensAs: 'garden-rules' },
        ]),
    ],
  });

  ctx.script({ text: 'Hello.' }, { text: 'It is shut.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Is it shut?');
  await ctx.settle();

  expect(ctx.requests[1]?.messages.at(-2)).toStrictEqual({
    role: 'user',
    text: expect.stringContaining('\n## Rules\n\nShut the gate.\n'),
  });
});

test.each([
  { name: 'a block', isStatus: {} },
  { name: 'a status line', isStatus: { isStatus: true } as const },
])(
  'it erases $name that quotes what a late result changed, once the result is forgotten',
  async (row) => {
    const ctx = await setupTest({
      readContext: () => [
        (query) =>
          Promise.resolve(
            query.changed.map((change) => ({
              title: 'Set before',
              text: `You set "${change.text}" on Sunday too.`,
              sources: [],
              ...row.isStatus,
            })),
          ),
      ],
    });

    ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

    ctx.script({ text: 'It is set.' }, { text: 'Still here.' });

    const late = await ctx.tell('The reminder is set.');

    await ctx.settle();

    const before = await ctx.readRecordTexts();

    await ctx.forget(late);
    await ctx.say('Are you there?');
    await ctx.settle();

    const after = await ctx.readRecordTexts();

    expect({
      before: before.filter((text) => text.includes('on Sunday too')).length,
      after: after.filter((text) => text.includes('on Sunday too')).length,
      sent: ctx.requests.map((request) =>
        JSON.stringify(request.messages).includes('on Sunday too'),
      ),
    }).toStrictEqual({ before: 1, after: 0, sent: [true, false] });
  },
);
