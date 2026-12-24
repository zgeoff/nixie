import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

// A whole nixie with one page on the conversation, which keeps each line that nixie sends it.
async function setupTest() {
  const lines: unknown[] = [];

  const testHost = await startAssistantTestHost([], {
    isStoreInMemory: true,
    live: {
      watchers: {
        read: (threadID) => (threadID === 'conversation' ? 1 : 0),
        subscribe: () => () => {},
      },
      previewsFor: (name) => (preview) => {
        lines.push({ name, ...preview });
      },
      readLastShownAtMs: () => null,
      writeTurnPreview: () => {},
    },
  });

  const you = testHost.nixie.you;
  const instructions = 'Write one short status phrase';
  const isAsk = (request: ModelRequest) => request.system.includes(instructions);

  return {
    lines,
    advanceClock: testHost.advanceClock,
    requests: testHost.scripted.requests,
    script: (...replies: readonly ScriptedReply[]) => {
      for (const reply of replies) {
        testHost.scripted.push({ ...reply, when: (request) => !isAsk(request) });
      }
    },
    scriptLine: (text: string) => {
      testHost.scripted.push({ text, when: isAsk });
    },
    listAsks: () => testHost.scripted.requests.filter((request) => isAsk(request)),
    chooseSmallModel: () =>
      you.act('models.choose', {
        small: { provider: 'shed', model: 'orchard-small', effort: 'low' },
      }),
    writePersona: (text: string) =>
      you.act('instructions.edit', { prompt: 'persona', version: null, body: text }),
    post: async (text: string) => {
      const posted = await you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      return posted.value.messageID;
    },
    forgetMessage: (messageID: string) => you.act('conversation.forget', { messageID }),
    readTexts: async () => {
      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.flatMap((message) => (message.state === 'present' ? [message.text] : []));
    },
  };
}

test('it writes a line in a long turn of the conversation, in the voice of the persona, on the model for small requests', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  await ctx.chooseSmallModel();
  await ctx.writePersona('You speak like a gardener.');

  ctx.script(
    { toolUses: [{ name: 'notebook_list', input: {} }] },
    { text: 'No pelicans.', gate: gate.promise },
  );

  ctx.scriptLine('Looking through the notes…');

  await ctx.post('Any pelicans?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  ctx.advanceClock(6000);

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(1);
  });

  gate.resolve();

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(2);
  });

  const texts = await ctx.readTexts();

  expect({ lines: ctx.lines, ask: ctx.listAsks()[0], texts }).toStrictEqual({
    lines: [
      { name: 'workingline', threadID: 'conversation', value: 'Looking through the notes…' },
      { name: 'workingline', threadID: 'conversation', value: null },
    ],
    ask: expect.objectContaining({
      system: expect.stringContaining(
        'You speak like a gardener.\n\nWrite one short status phrase',
      ),
      messages: [
        {
          role: 'user',
          text: expect.stringMatching(/^notebook_list \{\} done /u),
        },
      ],
      tools: [],
    }),
    texts: ['Any pelicans?', 'No pelicans.'],
  });
});

test('it takes the line away when you forget something, and writes none until the next turn', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  await ctx.chooseSmallModel();

  ctx.script({ text: 'Noted.' });

  const first = await ctx.post('The heron has a blue ring.');

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toHaveLength(2);
  });

  ctx.script(
    { toolUses: [{ name: 'notebook_list', input: {} }] },
    { toolUses: [{ name: 'notebook_list', input: {} }], gate: gate.promise },
    { toolUses: [{ name: 'notebook_list', input: {} }] },
    { text: 'No birds.', gate: gate.promise },
  );

  ctx.scriptLine('Looking through the notes…');

  await ctx.post('Any birds?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  ctx.advanceClock(6000);

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(1);
  });

  await ctx.forgetMessage(first);

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(2);
  });

  gate.resolve();
  ctx.advanceClock(20_000);

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('No birds.');
  });

  expect({ lines: ctx.lines, asks: ctx.listAsks().length }).toStrictEqual({
    lines: [
      { name: 'workingline', threadID: 'conversation', value: 'Looking through the notes…' },
      { name: 'workingline', threadID: 'conversation', value: null },
    ],
    asks: 1,
  });
});

test('it asks no model for a line until you choose one for small requests', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'notebook_list', input: {} }] },
    { text: 'No pelicans.', gate: gate.promise },
  );

  await ctx.post('Any pelicans?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  ctx.advanceClock(30_000);
  gate.resolve();

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('No pelicans.');
  });

  expect({ lines: ctx.lines, asks: ctx.listAsks() }).toStrictEqual({ lines: [], asks: [] });
});
