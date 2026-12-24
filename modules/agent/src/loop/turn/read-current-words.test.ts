import { expect, test } from 'bun:test';
import type { ContextSource } from '../../types.ts';
import { buildNoteTool } from '../test-utils/build-scripted-surface.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden(options);

  const reached = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();

  return {
    ...garden,

    // Holds the step at the point that calls it, until open.
    hold: () => {
      reached.resolve();

      return opened.promise;
    },
    waitForHold: () => reached.promise,
    open: opened.resolve,

    // Everything each request says, as one text.
    readRequests: () => garden.requests.map((request) => JSON.stringify(request.messages)),
  };
}

test('it opens no turn for a message that is forgotten while the step reads it', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  ctx.hooks.reading = () => {
    delete ctx.hooks.reading;

    return ctx.hold();
  };

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.waitForHold();

  // The message is read in a transaction, so the forget waits for it and commits just after.
  const forgotten = ctx.forget(secret);

  ctx.open();

  await forgotten;

  await ctx.settle();
  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.requests.map((request) => request.messages)).toStrictEqual([
    [{ role: 'user', text: expect.stringContaining('\nHi.\n') }],
  ]);
});

test('it keeps no words of a message that is forgotten as it joins a turn', async () => {
  const ctx = await setupTest();

  const joining = Promise.withResolvers<string>();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  ctx.hooks.digging = async () => {
    ctx.hooks.reading = () => {
      delete ctx.hooks.reading;

      return ctx.hold();
    };

    const secret = await ctx.say('The shed code is 4417.');

    joining.resolve(secret);
  };

  await ctx.say('Dig the north bed.');
  await ctx.waitForHold();

  const secret = await joining.promise;

  // The message is read in a transaction, so the forget waits for it and commits just after.
  const forgotten = ctx.forget(secret);

  ctx.open();

  await forgotten;

  await ctx.settle();

  expect(ctx.readRequests().map((words) => words.includes('4417'))).toStrictEqual([false, false]);
});

test('it keeps no context that was read for a message forgotten in the meantime', async () => {
  const ctx = await setupTest({
    readContext: () => [
      async (query) => {
        await ctx.hold();

        return [{ title: 'Garden', text: `On ${query.text}`, sources: [] }];
      },
    ],
  });

  ctx.script({ text: 'Hello.' });

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.waitForHold();
  await ctx.forget(secret);

  ctx.open();

  await ctx.settle();

  const texts = await ctx.readRecordTexts();

  expect(texts.filter((text) => text.includes('4417'))).toStrictEqual([]);
});

test('it says that context was left out when what it quotes is forgotten in the meantime', async () => {
  const sources: ContextSource[] = [];

  const ctx = await setupTest({ readContext: () => sources });

  ctx.script({ text: 'Noted.' }, { text: 'Hello.' });

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.startFresh();

  sources.push(async () => {
    await ctx.hold();

    return [
      {
        title: 'Shed',
        text: 'The code is 4417.',
        sources: [{ type: 'threads.message', id: secret }],
      },
      { title: 'Garden', text: 'The beans are up.', sources: [] },
    ];
  });

  await ctx.say('Hi.');
  await ctx.waitForHold();
  await ctx.forget(secret);

  ctx.open();

  await ctx.settle();

  expect(ctx.requests[1]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /## Context that was left out\n\nPart of your context was left out, because something it quotes was forgotten\.\n\n## Garden\n\nThe beans are up\./u,
      ),
    },
    { role: 'user', text: expect.stringContaining('\nHi.\n') },
  ]);
});

test('it keeps the context that quotes something forgotten before the reader read it', async () => {
  const sources: ContextSource[] = [];

  const ctx = await setupTest({ readContext: () => sources });

  ctx.script({ text: 'Noted.' }, { text: 'Hello.' });

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.forget(secret);

  sources.push(() =>
    Promise.resolve([
      {
        title: 'Shed',
        text: 'One message was forgotten. The beans are up.',
        sources: [{ type: 'threads.message', id: secret }],
      },
    ]),
  );

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.requests[1]?.messages).toContainEqual({
    role: 'user',
    text: expect.stringContaining('## Shed\n\nOne message was forgotten. The beans are up.'),
  });
});

test('it keeps the context that quotes something forgotten while an earlier reader read', async () => {
  const sources: ContextSource[] = [];

  const ctx = await setupTest({ readContext: () => sources });

  ctx.script({ text: 'Noted.' }, { text: 'Hello.' });

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.startFresh();

  sources.push(
    async () => {
      await ctx.forget(secret);

      return [];
    },
    () =>
      Promise.resolve([
        {
          title: 'Shed',
          text: 'One message was forgotten. The beans are up.',
          sources: [{ type: 'threads.message', id: secret }],
        },
      ]),
  );

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.requests[1]?.messages).toContainEqual({
    role: 'user',
    text: expect.stringContaining('## Shed\n\nOne message was forgotten. The beans are up.'),
  });
});

test('it keeps no words of a tool result that quotes something forgotten before it is kept', async () => {
  const ctx = await setupTest({ bedSuffix: ' (code 4417)' });

  ctx.script(
    { text: 'Noted.' },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
  );

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.startFresh();

  ctx.hooks.quotes = [{ type: 'threads.message', id: secret }];
  ctx.hooks.acted = ctx.hold;

  await ctx.say('Dig the north bed.');
  await ctx.waitForHold();
  await ctx.forget(secret);

  ctx.open();

  await ctx.settle();

  const results = ctx.requests[2]?.messages.filter((message) => message.role === 'result');

  expect(results?.map((result) => result.text)).toStrictEqual(['(This result was forgotten.)']);
});

test('it keeps no words of a result that no action gave when its source is forgotten before it is kept', async () => {
  const quoted: string[] = [];

  const ctx = await setupTest({
    tools: [
      {
        ...buildNoteTool(),
        answer: async () => {
          await ctx.hold();

          return {
            kind: 'gated',
            text: 'Read this first: the shed code is 4417.',
            isError: true,
            sources: quoted.map((id) => ({ type: 'threads.message', id })),
            isPrivate: false,
          };
        },
      },
    ],
  });

  ctx.script(
    { text: 'Noted.' },
    { toolUses: [{ name: 'notes_write', input: {} }] },
    { text: 'Hm.' },
  );

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.startFresh();

  quoted.push(secret);

  await ctx.say('Write a note.');
  await ctx.waitForHold();
  await ctx.forget(secret);

  ctx.open();

  await ctx.settle();

  expect(ctx.requests[2]?.messages.at(-1)).toMatchObject({ text: '(This result was forgotten.)' });
});

test('it keeps the words of a tool result whose source was forgotten before the tool read it', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Noted.' },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
  );

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.forget(secret);

  ctx.hooks.quotes = [{ type: 'threads.message', id: secret }];

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    result: ctx.requests[2]?.messages.at(-1),
    sources: records.flatMap((record) => (record.kind === 'tool-use-ended' ? record.sources : [])),
  }).toStrictEqual({
    result: {
      role: 'result',
      toolUseID: expect.any(String),
      name: 'garden_dig',
      isError: false,
      text: 'The north bed is dug.',
    },
    sources: [{ type: 'threads.message', id: secret }],
  });
});

test('it keeps no words of a tool result whose action is forgotten before the result is kept', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] }, { text: 'Dug.' });

  ctx.hooks.acted = async (actionID) => {
    await ctx.forgetAction(actionID);
  };

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  expect(ctx.requests[1]?.messages.at(-1)).toMatchObject({ text: '(This result was forgotten.)' });
});

test('it rebuilds a transcript with no word of a message that is forgotten as the step reads it back', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' }, { text: 'Three.' });

  const first = await ctx.say('The beans are up.');

  await ctx.settle();

  const secret = await ctx.say('The shed code is 4417.');

  await ctx.settle();
  await ctx.forget(first);

  // The step words the new message first, then the old ones for the transcript it rebuilds.
  ctx.hooks.reading = () => {
    ctx.hooks.reading = () => {
      delete ctx.hooks.reading;

      return ctx.hold();
    };

    return Promise.resolve();
  };

  await ctx.say('Hi.');
  await ctx.waitForHold();

  // The message is read in a transaction, so the forget waits for it and commits just after.
  const forgotten = ctx.forget(secret);

  ctx.open();

  await forgotten;

  await ctx.settle();

  expect({
    isRebuilt: ctx.readRequests()[2]?.includes('These are the recent messages of this thread'),
    hasSecret: ctx.readRequests()[2]?.includes('4417'),
  }).toStrictEqual({ isRebuilt: true, hasSecret: false });
});
