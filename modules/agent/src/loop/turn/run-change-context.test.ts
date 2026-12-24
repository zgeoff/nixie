import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { ContextBlock, ContextQuery, ContextSource, ToolOutcome } from '../../types.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import { waitForAbort } from './wait-for-abort.ts';

type Answer = (query: ContextQuery, signal: AbortSignal) => Promise<readonly ContextBlock[]>;

async function setupTest() {
  const asked: Pick<ContextQuery, 'text' | 'changed'>[] = [];

  // What each source answers, and what each use of the tool comes to beside its text.
  const script: { sources: Answer[]; outcome: Partial<ToolOutcome> } = { sources: [], outcome: {} };

  const readContext = (): readonly ContextSource[] => [
    (query) => {
      asked.push({ text: query.text, changed: query.changed });

      return Promise.resolve([]);
    },
    ...script.sources,
  ];

  const garden = await startGarden({
    readContext,
    tools: [
      {
        name: 'set_reminder',
        description: 'Sets a reminder.',
        inputSchema: {},
        answer: (use) => ({
          kind: 'done',
          text: 'The reminder is set.',
          isError: false,
          sources: [],
          isPrivate: false,
          changed: {
            operation: 'reminders.set',
            text: z.object({ text: z.string() }).parse(use.input).text,
          },
          ...script.outcome,
        }),
      },
    ],
  });

  return {
    ...garden,
    scriptModel: garden.script,
    script,
    asked,

    // The blocks that answer a change, for a source that has nothing for a message.
    buildSource:
      (blocks: readonly ContextBlock[]): Answer =>
      (query) => {
        const given = query.changed.length === 0 ? [] : blocks;

        return Promise.resolve(given);
      },
    remind: (text: string) => ({ name: 'set_reminder', input: { text } }),
    readTexts: (index: number) =>
      (garden.requests[index]?.messages ?? []).flatMap((message) =>
        message.role === 'user' || message.role === 'result' ? [message.text] : [],
      ),
  };
}

test('it asks each source once for all that one answer changed, and brings the blocks to the next request', async () => {
  const ctx = await setupTest();

  ctx.script.sources = [
    ctx.buildSource([{ title: 'Memories', text: 'Robin reads letters on Sundays.', sources: [] }]),
  ];

  ctx.scriptModel(
    { toolUses: [ctx.remind('Return the books'), ctx.remind('Post the letter')] },
    { text: 'Both are set.' },
  );

  await ctx.say('Set both reminders.');
  await ctx.settle();

  expect({
    asked: ctx.asked,
    isBrought: ctx.readTexts(1).map((text) => text.includes('Robin reads letters on Sundays.')),
  }).toStrictEqual({
    asked: [
      { text: 'Set both reminders.', changed: [] },
      {
        text: '',
        changed: [
          { operation: 'reminders.set', text: 'Return the books' },
          { operation: 'reminders.set', text: 'Post the letter' },
        ],
      },
    ],

    // The message, the two results, then the block.
    isBrought: [false, false, false, true],
  });
});

test('#addRelatedMemory keeps the text of a related item out of the stored result, so a forget leaves no copy', async () => {
  const ctx = await setupTest();
  const hi = await ctx.say('Hi.', false);

  ctx.script.sources = [
    ctx.buildSource([
      {
        title: 'Memories',
        text: 'Robin reads letters on Sundays.',
        sources: [{ type: 'threads.message', id: hi }],
      },
    ]),
  ];

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

  await ctx.say('Set a reminder.');
  await ctx.settle();

  const before = await ctx.readRecordTexts();

  await ctx.forget(hi);

  const after = await ctx.readRecordTexts();

  expect({
    before: before.filter((text) => text.includes('Sundays')).length,
    after: after.filter((text) => text.includes('Sundays')).length,
    hasResult: after.some((text) => text.includes('The reminder is set.')),
  }).toStrictEqual({ before: 1, after: 0, hasResult: true });
});

test.each([
  { title: 'fails', answer: () => Promise.reject(new Error('the shelf is locked')) },
  {
    title: 'gives what no record can hold',
    answer: () =>
      Promise.resolve([{ title: 'Notes', text: 'Peas.', sources: [], render: () => 'Peas.' }]),
  },
  { title: 'takes over 3 seconds', answer: () => new Promise<never>(() => {}) },
])(
  'it goes on with what the other sources gave when one $title, and says nothing of it',
  async (row) => {
    const ctx = await setupTest();

    ctx.script.sources = [
      (query) => (query.changed.length === 0 ? Promise.resolve([]) : row.answer()),
      ctx.buildSource([
        { title: 'Memories', text: 'Robin reads letters on Sundays.', sources: [] },
      ]),
    ];

    ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

    await ctx.say('Set a reminder.');
    await ctx.settle();

    ctx.clock.advance(3000);

    await ctx.settle();

    expect({
      count: ctx.requests.length,
      isBrought: ctx.readTexts(1).map((text) => text.includes('Sundays')),
      isTold: ctx.readTexts(1).some((text) => text.includes('failed to load')),
    }).toStrictEqual({ count: 2, isBrought: [false, false, true], isTold: false });
  },
);

test('it asks no source again after a crash, when none of them had anything', async () => {
  const ctx = await setupTest();

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] });

  const held = ctx.scriptHeld({ text: 'Lost.' });

  ctx.scriptModel({ text: 'It is set.' });

  await ctx.say('Set a reminder.');

  await held.entered;

  await ctx.crashNow();

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect({ asked: ctx.asked.length, log: await ctx.readLog() }).toStrictEqual({
    asked: 2,
    log: ['said: It is set.', 'turn finished'],
  });
});

test('it asks no source about a private action', async () => {
  const ctx = await setupTest();

  ctx.script.outcome = { isPrivate: true };

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

  await ctx.say('Set a reminder.');
  await ctx.settle();

  expect({ asked: ctx.asked.length, count: ctx.requests.length }).toStrictEqual({
    asked: 1,
    count: 2,
  });
});

test('it asks no source once the user interrupted the turn', async () => {
  const ctx = await setupTest();

  ctx.scriptModel({
    toolUses: [ctx.remind('Post the letter'), { name: 'garden_dig', input: { bed: 'north' } }],
  });

  ctx.hooks.digging = waitForAbort;

  await ctx.say('Set a reminder, then dig.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  expect({ asked: ctx.asked.length, log: await ctx.readLog() }).toStrictEqual({
    asked: 1,
    log: ['turn interrupted'],
  });
});

test('it stops asking when the user interrupts as a source reads', async () => {
  const ctx = await setupTest();

  const signals: AbortSignal[] = [];

  ctx.script.sources = [
    (query, signal) => {
      if (query.changed.length === 0) {
        return Promise.resolve([]);
      }

      signals.push(signal);

      return new Promise(() => {});
    },
  ];

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] });

  await ctx.say('Set a reminder.');
  await ctx.settle();
  await ctx.interrupt();
  await ctx.settle();

  expect({
    signals: signals.map((signal) => signal.aborted),
    count: ctx.requests.length,
    log: await ctx.readLog(),
  }).toStrictEqual({ signals: [true], count: 1, log: ['turn interrupted'] });
});

test('it leaves out a block that quotes what the user forgot as the source read', async () => {
  const ctx = await setupTest();
  const hi = await ctx.say('Hi.', false);

  ctx.script.sources = [
    async (query) => {
      if (query.changed.length === 0) {
        return [];
      }

      await ctx.forget(hi);

      return [
        {
          title: 'Memories',
          text: 'Robin reads letters on Sundays.',
          sources: [{ type: 'threads.message', id: hi }],
        },
      ];
    },
  ];

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

  await ctx.say('Set a reminder.');
  await ctx.settle();

  expect({
    log: await ctx.readLog(),
    isBrought: JSON.stringify(ctx.requests).includes('Sundays'),
  }).toStrictEqual({ log: ['said: It is set.', 'turn finished'], isBrought: false });
});

test('it gives a message that came as the tool ran a context of its own', async () => {
  const ctx = await setupTest();

  ctx.scriptModel(
    {
      toolUses: [ctx.remind('Post the letter'), { name: 'garden_dig', input: { bed: 'north' } }],
    },
    { text: 'Done.' },
  );

  ctx.hooks.digging = async () => {
    await ctx.say('And water it.');
  };

  await ctx.say('Set a reminder, then dig.');
  await ctx.settle();

  expect(ctx.asked).toStrictEqual([
    { text: 'Set a reminder, then dig.', changed: [] },
    { text: 'And water it.', changed: [] },
    { text: '', changed: [{ operation: 'reminders.set', text: 'Post the letter' }] },
  ]);
});

test('it asks about what a late result changed together with its message', async () => {
  const ctx = await setupTest();

  ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

  ctx.scriptModel({ text: 'I see.' });

  await ctx.tell('You may set it.');
  await ctx.settle();

  expect(ctx.asked).toStrictEqual([
    {
      text: 'You may set it.',
      changed: [{ operation: 'reminders.set', text: 'Post the letter' }],
    },
  ]);
});

test('it keeps the shown items as they were checked, whatever the source does with its list later', async () => {
  const ctx = await setupTest();

  const shownItems = ['memory:k3f9@4'];

  ctx.script.sources = [
    (query, signal) => {
      if (query.changed.length === 0) {
        return Promise.resolve([]);
      }

      signal.addEventListener('abort', () => {
        shownItems.push('words that nobody checked');
      });

      return Promise.resolve([{ title: 'Memories', text: 'Peas.', sources: [], shownItems }]);
    },
  ];

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

  await ctx.say('Set a reminder.');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect(
    records.flatMap((record) => (record.kind === 'context' ? record.shownItems : [])),
  ).toStrictEqual(['memory:k3f9@4']);
});

test('it erases a block that quotes the change once what the change came from is forgotten', async () => {
  const ctx = await setupTest();
  const hi = await ctx.say('Hi.', false);

  ctx.script.outcome = { sources: [{ type: 'threads.message', id: hi }] };

  ctx.script.sources = [
    (query) =>
      Promise.resolve(
        query.changed.map((change) => ({
          title: 'Set before',
          text: `You set "${change.text}" on Sunday too.`,
          sources: [],
        })),
      ),
  ];

  ctx.scriptModel({ toolUses: [ctx.remind('Post the letter')] }, { text: 'It is set.' });

  await ctx.say('Set a reminder.');
  await ctx.settle();

  const before = await ctx.readRecordTexts();

  await ctx.forget(hi);

  const after = await ctx.readRecordTexts();

  expect({
    before: before.filter((text) => text.includes('on Sunday too')).length,
    after: after.filter((text) => text.includes('on Sunday too')).length,
  }).toStrictEqual({ before: 1, after: 0 });
});
