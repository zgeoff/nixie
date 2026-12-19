import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import { PNG, createOutsideStorage } from '@heynixie/files/test-utils';
import { defineFeature } from '@heynixie/kernel';
import type { Scope, WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { messages, text, threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { ToolOutcome } from '../../types.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import { agent } from './agent.ts';
import { modelThreads } from './model-threads.ts';

interface GardenScope extends Scope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: never;
}

// A garden's thread that a scripted model runs, whose requests carry two pictures at most.
async function setupTest() {
  const scripted = buildScriptedProvider();
  const ends: string[] = [];
  const shown: { pictures: readonly string[] } = { pictures: [] };

  const keeping = files({
    storage: createOutsideStorage().storage,
    userID: 'owner',
    threadType: 'threads.thread',
    uploads: [{ types: ['image/png', 'audio/mpeg'], maxBytes: 64 }],
  });

  const showPictures = (): Promise<ToolOutcome> =>
    Promise.resolve({
      kind: 'done',
      text: 'Painted.',
      isError: false,
      isPrivate: false,
      sources: [],
      pictures: shown.pictures,
    });

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: {},
    migrations: [],
    uses: {
      threads: messages({}),
      work: modelThreads<GardenScope>({
        slots: 1,
        system: () => Promise.resolve('You tend a garden.'),
        turnEnded: (_tx, end) => {
          ends.push(end.outcome);

          return Promise.resolve();
        },
      }),
    },
  });

  const garden = kit.feature({ operations: {} });

  const testHost = await startTestHost({
    features: [garden],
    services: [
      keeping,
      threads({
        actorID: 'assistant',
        userID: 'owner',
        operationsFor: () => ['agent.transcript'],
        exchange: { limit: 4, tells: 'bed' },
        giveFiles: keeping.give,
      }),
      agent({
        harness: () => scripted.provider,
        files: keeping.ofThread,
        readModel: () =>
          Promise.resolve({
            profile: null,
            contextWindow: 100_000,
            images: { count: 2, bytes: 1000 },
            send: () => fetch(''),
          }),
        surface: () => ({
          tools: () => ({ specs: () => Promise.resolve([]), use: showPictures }),
          wordMessage: (message) => {
            const said = text.is(message) ? message.value : null;

            return Promise.resolve({
              messageID: message.id,
              atMs: message.atMs,
              from: 'owner',
              text: said?.text ?? null,
              files: said?.files ?? [],
              source: { type: 'threads.message', id: message.id },
            });
          },
        }),
        context: () => Promise.resolve([]),
        zone: 'UTC',
        ownerName: 'Robin',
      }),
    ],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    workers: 'running',
  });

  const inGarden = (work: (wired: WiredTx) => Promise<unknown>) =>
    testHost.write(garden, async (tx) => {
      await work(tx.wired);
    });

  await inGarden((wired) => kit.uses.work.open(wired, { id: 'bed', name: 'Bed', cause: [] }));

  const owner = { id: 'owner', label: 'you' };

  const sentPicture = {
    marker: expect.stringMatching(/^<dropped-image id="[\w-]+" n="1"\/>$/u),
    mediaType: 'image/png',
    data: PNG.toBase64(),
  };

  return {
    sentPicture,
    requests: scripted.requests,
    script: scripted.push,
    showNext: (fileID: string) => {
      shown.pictures = [fileID];
    },
    upload: async (name: string, mediaType: string, durationMs?: number) => {
      const made = await testHost.capability().act('files.upload', {
        name,
        mediaType,
        bytes: PNG.byteLength,
        ...(durationMs === undefined ? {} : { durationMs }),
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const file = made.value.file;

      await keeping.web.writeUpload(file, PNG);

      return file;
    },

    // Sends the message and waits until the model has answered it.
    tell: async (words: string, fileIDs: readonly string[]) => {
      const before = ends.length;

      await inGarden(async (wired) => {
        const delivered = await kit.uses.threads.deliver(wired, 'bed', 'text', {
          key: words,
          value: { text: words, files: [...fileIDs] },
          copies: [],
          wake: true,
          from: { action: { id: `post-${words}`, actor: owner, cause: [] } },
        });

        expect(delivered.kind).toBe('accepted');
      });

      await waitFor(() => {
        expect(ends).toHaveLength(before + 1);
      });
    },
    forget: (fileID: string) =>
      testHost
        .capability()
        .actUnchecked('kernel.forget', { subject: { type: 'files.file', id: fileID } }),
  };
}

test("it gives the model a message's picture beside its marker, and only a marker for a recording", async () => {
  const ctx = await setupTest();
  const leaf = await ctx.upload('leaf.png', 'image/png');
  const wind = await ctx.upload('wind.mp3', 'audio/mpeg', 83_000);

  ctx.script({ text: 'A bean leaf.' });

  await ctx.tell('What is this?', [leaf, wind]);

  expect(ctx.requests[0]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /What is this\?\n<dropped-audio id="[\w-]+" n="1" name="wind\.mp3" duration="1:23"\/>\n<\/owner-message>$/u,
      ),
      pictures: [ctx.sentPicture],
    },
  ]);
});

test('it gives the model the picture a tool result shows, with no marker', async () => {
  const ctx = await setupTest();
  const leaf = await ctx.upload('leaf.png', 'image/png');

  ctx.script({ text: 'Seen.' }, { calls: [{ name: 'paint', input: {} }] }, { text: 'There.' });

  await ctx.tell('Here is a leaf', [leaf]);

  ctx.showNext(leaf);

  await ctx.tell('Paint it', []);

  expect(ctx.requests[2]?.messages.at(-1)).toMatchObject({
    role: 'result',
    text: 'Painted.',
    pictures: [{ mediaType: 'image/png', data: PNG.toBase64() }],
  });
});

test('it leaves the oldest pictures out past the limit, says so once, and repeats that request exactly', async () => {
  const ctx = await setupTest();
  const first = await ctx.upload('one.png', 'image/png');
  const second = await ctx.upload('two.png', 'image/png');
  const third = await ctx.upload('three.png', 'image/png');

  ctx.script({ text: 'One.' }, { text: 'Two and three.' }, { text: 'Yes.' });

  await ctx.tell('The first', [first]);
  await ctx.tell('Two more', [second, third]);
  await ctx.tell('Still there?', []);

  const cut = ctx.requests[1]?.messages ?? [];
  const secondPicture = expect.objectContaining({ data: PNG.toBase64() });

  expect(cut).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(/<\/owner-message>\n<dropped-image id="[\w-]+" n="1"\/>$/u),
    },
    expect.objectContaining({ role: 'assistant' }),
    expect.objectContaining({
      pictures: [ctx.sentPicture, secondPicture],
    }),
    {
      role: 'user',
      text: expect.stringContaining(
        'nixie left out 1 older image. You can no longer see it: a marker stands where each one was.',
      ),
    },
  ]);

  expect(ctx.requests[2]?.messages.slice(0, cut.length)).toStrictEqual([...cut]);
});

test('it opens the transcript again without a picture that was forgotten', async () => {
  const ctx = await setupTest();
  const leaf = await ctx.upload('leaf.png', 'image/png');

  ctx.script({ text: 'A leaf.' }, { text: 'No.' });

  await ctx.tell('Look at this', [leaf]);
  await ctx.forget(leaf);
  await ctx.tell('Can you still see it?', []);

  const words = JSON.stringify(ctx.requests[1]?.messages);

  expect({
    hasMessage: words.includes('Look at this'),
    hasMarker: words.includes('dropped-image'),
    hasPicture: words.includes(PNG.toBase64()),
  }).toStrictEqual({ hasMessage: true, hasMarker: false, hasPicture: false });
});
