import { expect, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openAnsweredThread } from '../test-utils/open-answered-thread.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

// A whole nixie with one page on an answered thread, which keeps each line that nixie sends it.
async function setupTest() {
  const lines: unknown[] = [];

  const watched = new Set<string>();

  const code = createFakeCodeRuntime(runFakeLines);

  const testHost = await startAssistantTestHost([], {
    isStoreInMemory: true,
    codeRunner: { runtime: code.runtime, image: 'code-test' },
    live: {
      watchers: {
        read: (threadID) => (watched.has(threadID) ? 1 : 0),
        subscribe: () => () => {},
      },
      previewsFor: (name) => (preview) => {
        lines.push({ name, ...preview });
      },
      writeTurnPreview: () => {},
    },
  });

  const you = testHost.nixie.you;

  const thread = await openAnsweredThread(you, testHost.scripted);

  watched.add(thread.inboxID);

  const opening = await readTestMessages(you);

  const instructions = 'Write one short status phrase';
  const isAsk = (request: ModelRequest) => request.system.includes(instructions);

  return {
    lines,
    inboxID: thread.inboxID,
    codeGate: code.gate,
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
    chooseAnotherDefault: async () => {
      const added = await you.act('agents.create', {
        name: 'Reed',
        persona: 'You chart the stars.',
      });

      invariant(added.kind === 'done');

      const chosen = await you.act('agents.choose-default', { agentID: added.value.agentID });

      invariant(chosen.kind === 'done');
    },
    writePersona: (text: string) =>
      you.act('instructions.edit', { prompt: 'persona', version: null, body: text }),
    post: async (text: string) => {
      const posted = await postTestMessage(you, { message: text });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      return posted.value.messageID;
    },
    forgetMessage: (messageID: string) => you.act('conversation.forget', { messageID }),

    // The words of each message since the thread's first answer.
    readTexts: async () => {
      const read = await readTestMessages(you);

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value
        .slice(opening.value.length)
        .flatMap((message) => (message.text === null ? [] : [message.text]));
    },
  };
}

test('it uses the working agent’s persona on the small model after a default change', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  await ctx.chooseSmallModel();
  await ctx.writePersona('You speak like a gardener.');
  await ctx.chooseAnotherDefault();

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
      { name: 'workingline', threadID: ctx.inboxID, value: 'Looking through the notes…' },
      { name: 'workingline', threadID: ctx.inboxID, value: null },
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

test('it tells the small model what a tool that still runs was given', async () => {
  const ctx = await setupTest();

  ctx.codeGate.isHeld = true;

  await ctx.chooseSmallModel();

  ctx.script(
    {
      toolUses: [{ name: 'code_run', input: { language: 'bash', program: 'write plan.txt peas' } }],
    },
    { text: 'Planned.' },
  );

  ctx.scriptLine('Writing the plan…');

  await ctx.post('Plan the peas.');

  await waitFor(() => {
    expect(ctx.codeGate.waiting).toHaveLength(1);
  });

  ctx.advanceClock(6000);

  await waitFor(() => {
    expect(ctx.lines).toHaveLength(1);
  });

  ctx.codeGate.isHeld = false;

  for (const release of ctx.codeGate.waiting) {
    release.resolve();
  }

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('Planned.');
  });

  expect(ctx.listAsks()[0]?.messages).toStrictEqual([
    { role: 'user', text: 'code_run {"language":"bash","program":"write plan.txt peas"}' },
  ]);
});

test('it keeps the current working line when you forget an earlier message', async () => {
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

  expect(ctx.lines).toHaveLength(1);

  gate.resolve();
  ctx.advanceClock(20_000);

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain('No birds.');
  });

  expect({ lines: ctx.lines, asks: ctx.listAsks().length }).toStrictEqual({
    lines: [
      { name: 'workingline', threadID: ctx.inboxID, value: 'Looking through the notes…' },
      { name: 'workingline', threadID: ctx.inboxID, value: null },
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
