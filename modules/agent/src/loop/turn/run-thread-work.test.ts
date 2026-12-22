import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { modelLoop } from '../model-loop.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import type { ScriptedReply } from '../test-utils/build-scripted-provider.ts';
import { buildScriptedSurface } from '../test-utils/build-scripted-surface.ts';
import { createStubChat } from '../test-utils/create-stub-chat.ts';
import { maskRequestIDs } from '../test-utils/mask-request-ids.ts';
import { startGarden } from '../test-utils/start-garden.ts';

interface SaidTwice {
  readonly stepped: string;
  readonly polled: string;
}

// One conversation on a thread that the threads service steps, and the same one on a thread that
// the loop polls.
async function setupTest() {
  const garden = await startGarden();

  const scripted = buildScriptedProvider();

  const chat = createStubChat([
    { threadID: 'bed', hasHeadsUp: true, keepsRetrying: true, requestLimit: null },
  ]);

  const surface = buildScriptedSurface([
    {
      name: 'garden_dig',
      description: 'Digs a bed.',
      inputSchema: {},
      answer: () => ({
        kind: 'done',
        text: 'The north bed is dug.',
        isError: false,
        sources: [],
        isPrivate: false,
      }),
    },
  ]);

  const loop = modelLoop({
    provider: scripted.provider,
    threads: chat.threads,
    tools: surface.tools,
    system: 'You tend a garden.',
    timeZone: 'UTC',
    ownerName: 'Robin',
  });

  const testHost = await startTestHost({ features: [chat.feature, loop.feature] });

  chat.bind({
    capability: testHost.capability(),
    read: (work) => testHost.read(chat.feature, work),
    write: (work) => testHost.write(chat.feature, work),
  });

  return {
    script: (...replies: readonly ScriptedReply[]) => {
      garden.script(...replies);
      scripted.push(...replies);
    },
    say: async (words: string) => {
      const stepped = await garden.say(words);
      const polled = await chat.say('bed', words);

      await garden.settle();
      await testHost.runWorker('agent.thread-bed');

      return { stepped, polled };
    },
    forget: async (said: SaidTwice) => {
      await garden.forget(said.stepped);

      await testHost.write(chat.feature, (tx) =>
        tx.forget({ type: 'chat.message', id: said.polled }),
      );
    },
    readRequests: () => ({
      stepped: maskRequestIDs(
        garden.requests.map((request) => ({
          cacheKey: request.cacheKey,
          system: request.system,
          tools: request.tools,

          // Only a stepped thread reads the time since its last turn.
          messages: request.messages.map((message) =>
            message.role === 'user'
              ? {
                  role: message.role,
                  text: message.text.replaceAll(/ since-[a-z-]+="[^"]*"/gu, ''),
                }
              : message,
          ),
        })),
      ),
      polled: maskRequestIDs(scripted.requests),
    }),
  };
}

test('it sends the same requests for a stepped thread as for a polled one, apart from the time since its last turn, through a tool use, a compaction, a forget and a refusal for size', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'On it.', calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    {
      text: 'Dug.',
      usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'Robin had the north bed dug.' },
    { text: 'Beans, then.' },
    { text: 'And peas.' },
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'Water them at dusk.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.say('Plant beans in it.');

  const peas = await ctx.say('And peas beside them.');

  await ctx.forget(peas);
  await ctx.say('When do I water?');

  const requests = ctx.readRequests();

  expect(requests.stepped).toStrictEqual(requests.polled);

  expect({
    count: requests.stepped.length,
    keys: requests.stepped.map((request) => request.cacheKey),
    last: requests.stepped.at(-1)?.messages.at(-1),
  }).toStrictEqual({
    count: 7,
    keys: [0, 0, 0, 1, 1, 2, 3],
    last: expect.stringContaining('When do I water?'),
  });
});
