import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Scope, WiredTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { messages, text, threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ToolHolder, ToolOutcome, ToolSurface } from '../../types.ts';
import { agent } from '../service/agent.ts';
import { modelThreads } from '../service/model-threads.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';

interface GardenScope extends Scope {
  readonly name: 'garden';
  readonly tables: object;
  readonly subjects: 'garden.bed';
}

// A garden's thread whose model counts beans, on a host that keeps results 30 days, beside a small
// feature that keeps moments: its own copy of what a transcript holds.
async function setupTest() {
  const dayMs = 86_400_000;
  const scripted = buildScriptedProvider();
  const ends: string[] = [];
  const bed = { type: 'garden.bed', id: 'bed-1' } as const;
  const dug = { eventID: '' };
  const countInput = z.object({});
  const countOutput = z.object({ beans: z.string() });

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: {} },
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

  const garden = kit.feature({
    projections: [
      kit.projection({
        name: 'beds',
        version: '1',
        kinds: ['garden.dug'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'garden.count': kit.operation({
        description: 'Counts the beans of a bed.',
        input: countInput,
        output: countOutput,
        sources: () => [bed],
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Count the beans.', fields: [] }),
        apply: async (tx) => {
          const opened = await tx.readPayload(dug.eventID);

          return done({ beans: opened.kind === 'present' ? 'forty beans' : 'none' });
        },
      }),
    },
  });

  const moments = defineFeature<object>()({
    name: 'moments',
    subjects: { moment: {} },
    migrations: [],
  });

  const keeping = moments.feature({
    projections: [
      moments.projection({
        name: 'moments',
        version: '1',
        kinds: ['moments.kept'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {},
  });

  const makeTools = (holder: ToolHolder): ToolSurface => {
    const runCount = async (): Promise<ToolOutcome> => {
      const counted = await holder.capability.actUnchecked('garden.count', {});

      invariant(counted.kind === 'done', 'the count is done');

      return {
        kind: 'done',
        text: JSON.stringify(counted.value),
        isError: false,
        isPrivate: false,
        sources: [bed],
        actionID: counted.actionID,
      };
    };

    return { specs: () => Promise.resolve([]), use: runCount };
  };

  const running = agent({
    harness: () => scripted.provider,
    resultsKeptMs: 30 * dayMs,
    readModel: () =>
      Promise.resolve({ profile: null, contextWindow: 100_000, send: () => fetch('') }),
    surface: () => ({
      tools: makeTools,
      wordMessage: (message, reader) => {
        const isOwn = message.from.kind === 'thread' && message.from.threadID === reader.threadID;

        return Promise.resolve({
          messageID: message.id,
          atMs: message.atMs,
          from: isOwn ? 'assistant' : 'owner',
          text: text.is(message) ? (message.value?.text ?? null) : null,
          source: { type: 'threads.message', id: message.id },
        });
      },
    }),
    context: () => Promise.resolve([]),
    zone: 'UTC',
    ownerName: 'Robin',
  });

  const testHost = await startTestHost({
    features: [garden, keeping],
    services: [
      threads({
        actorID: 'assistant',
        userID: 'owner',
        operationsFor: () => ['garden.count'],
        exchange: { limit: 4, tells: 'bed' },
      }),
      running,
    ],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    workers: 'running',
    resultsKeptMs: 30 * dayMs,
  });

  const inGarden = (work: (wired: WiredTx) => Promise<unknown>) =>
    testHost.write(garden, async (tx) => {
      await work(tx.wired);
    });

  const readResult = async () => {
    const entries = await testHost.read(garden, (tx) =>
      running.readTranscript(tx.wired, { threadID: 'bed' }),
    );

    return entries.find((entry) => entry.kind === 'call-ended')?.text ?? null;
  };

  const digging = await testHost.write(garden, (tx) =>
    tx.append({ kind: 'garden.dug', subject: bed, payload: { beans: 40 } }),
  );

  dug.eventID = digging.eventID;

  await inGarden((wired) => kit.uses.work.open(wired, { id: 'bed', name: 'Bed', cause: [] }));

  return {
    requests: scripted.requests,
    script: scripted.push,
    readResult,
    tell: async (words: string) => {
      const before = ends.length;

      await inGarden((wired) =>
        kit.uses.threads.deliver(wired, 'bed', 'text', {
          key: words,
          value: { text: words, files: [] },
          copies: [],
          wake: true,
        }),
      );

      await waitFor(() => {
        expect(ends).toHaveLength(before + 1);
      });
    },

    // Waits until the host has erased the result.
    expire: async () => {
      testHost.clock.advance(31 * dayMs);

      await waitFor(async () => {
        const result = await readResult();

        expect(result).toBeNull();
      });
    },
    keepMoment: () =>
      testHost.write(keeping, async (tx) => {
        const entries = await running.readTranscript(tx.wired, { threadID: 'bed' });

        const kept = entries.find((entry) => entry.kind === 'call-ended');

        const moment = await tx.append({
          kind: 'moments.kept',
          subject: tx.newSubject('moments.moment'),
          payload: { text: kept?.text ?? null },
          references: [{ role: 'copies', target: bed }],
        });

        return moment.eventID;
      }),
    readMoment: (eventID: string) => testHost.read(keeping, (tx) => tx.readPayload(eventID)),
    forgetBed: () => testHost.write(garden, (tx) => tx.forget(bed)),
  };
}

test("it expires a transcript's copy of a result with the result, and opens the transcript again with no notice", async () => {
  const ctx = await setupTest();

  ctx.script(
    { calls: [{ name: 'garden_count', input: {} }] },
    { text: 'Plenty.' },
    { text: 'Still plenty.' },
  );

  await ctx.tell('How many?');

  const before = await ctx.readResult();

  await ctx.expire();
  await ctx.tell('And now?');

  const [opening] = ctx.requests[2]?.messages ?? [];
  const words = JSON.stringify(ctx.requests[2]?.messages);

  expect(before).toContain('forty beans');
  expect(words).not.toContain('forty beans');
  expect(words).not.toContain('forgotten');
  expect(words).not.toContain('cleared your transcript');

  expect(opening).toMatchObject({
    text: expect.stringContaining(
      'These are the recent messages of this thread, oldest first:\n\n<owner-message',
    ),
  });
});

test('it lets a moment outlive the result it kept, until its source is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ calls: [{ name: 'garden_count', input: {} }] }, { text: 'Plenty.' });

  await ctx.tell('How many?');

  const moment = await ctx.keepMoment();

  await ctx.expire();

  const kept = await ctx.readMoment(moment);

  await ctx.forgetBed();

  const forgotten = await ctx.readMoment(moment);

  expect(kept).toMatchObject({
    kind: 'present',
    payload: { text: expect.stringContaining('forty beans') },
  });

  expect(forgotten).toMatchObject({ kind: 'erased' });
});
