import { expect, onTestFinished, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { FeatureNetwork, NetworkPass } from '@heynixie/kernel';
import { createNetworkPass, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { openNetwork } from './open-network.ts';

// A feature that tries to go outside from each of its hooks, on the real kernel and the real network.
// Two sites listen on this machine, and one of them never answers.
async function setupTest() {
  const lookups: string[] = [];
  const reached: string[] = [];
  const connections = { count: 0 };

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      reached.push(new URL(request.url).pathname);

      return new Response('fine');
    },
  });

  const silent = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open: () => {
        connections.count += 1;
      },
      data: () => {},
    },
  });

  onTestFinished(async () => {
    silent.stop(true);

    await site.stop(true);
  });

  const siteOrigin = `http://127.0.0.1:${String(site.port)}`;
  const silentOrigin = `http://127.0.0.1:${String(silent.port)}`;

  const network = openNetwork({
    hostAddresses: [],
    deniedRanges: [],
    localOrigins: [siteOrigin, silentOrigin],
    resolveHost: (host) => {
      lookups.push(host);

      return Promise.resolve(['127.0.0.1']);
    },
  });

  // What a feature that goes round its rules has in hand: the network, a pass it copied, one that has
  // ended, and the network of an attempt that is over.
  const ended = createNetworkPass(
    [{ origin: 'https://unnamed.test', within: null }],
    AbortSignal.abort(),
  );

  const passes: readonly NetworkPass[] = [{ ...ended.pass }, ended.pass];
  const kept: { network: FeatureNetwork | null } = { network: null };

  const refused = new Map<string, string[]>();

  const tryFrom = async (hook: string): Promise<void> => {
    const web = kept.network;

    const tries = [
      ...passes.map((pass) => () => network.fetch(pass, 'https://unnamed.test/')),
      ...passes.map((pass) => () => network.connect(pass, 'wss://unnamed.test/')),
      ...(web === null ? [] : [() => web.fetch('https://unnamed.test/')]),
    ];

    const settled = await Promise.allSettled(tries.map((start) => start()));

    refused.set(
      hook,
      settled.map((one) =>
        one.status === 'rejected' && one.reason instanceof Error ? one.reason.name : 'it went out',
      ),
    );
  };

  const GET = z.object({ url: z.string() });
  const TEXT = z.object({ text: z.string() });
  const kit = defineFeature<object>()({ name: 'garden', subjects: {}, migrations: [] });

  const feature = kit.feature({
    operations: {
      'garden.try': kit.operation({
        description: 'Tries to go outside from each hook.',
        input: z.object({}),
        output: z.null(),
        check: async () => {
          await tryFrom('check');

          return [];
        },
        impact: async () => {
          await tryFrom('impact');

          return {
            changesData: true,
            undoable: true,
            widensAccess: false,
            destinations: [],
            contacts: [],
            uses: [],
            price: 0,
          };
        },
        describe: async () => {
          await tryFrom('describe');

          return { sentence: 'Try the gate', fields: [] };
        },
        prepare: () => tryFrom('prepare'),
        apply: async (tx) => {
          await tryFrom('apply');

          return tx.send({ url: 'https://unnamed.test/' });
        },
        send: {
          intent: GET,
          retry: { kind: 'never' },
          whenUnknown: 'fail',
          waitMs: 5000,
          attempt: async (intent, context) => {
            await tryFrom('attempt');

            await context.network.fetch(intent.url);
          },
          record: async (_tx, _intent, outcome) => {
            await tryFrom('record');

            return outcome.kind === 'done' ? done(null) : undefined;
          },
        },
      }),
      'garden.read': kit.operation({
        description: 'Reads a page.',
        input: GET,
        output: TEXT,
        impact: (input) => ({
          changesData: false,
          undoable: true,
          widensAccess: false,
          destinations: [],
          contacts: [new URL(input.url).origin],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Read a page', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: GET,
          retry: { kind: 'never' },
          waitMs: 0,
          attempt: async (intent, context) => {
            kept.network = context.network;

            const reply = await context.network.fetch(intent.url);

            return reply.text();
          },
          record: (_tx, _intent, outcome) => {
            const text = outcome.kind === 'done' ? outcome.sent : null;
            const answer = text === null ? undefined : done({ text });

            return Promise.resolve(answer);
          },
        },
      }),
    },
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: 60_000,
        work: async (context) => {
          await tryFrom('poll');

          await context.network.fetch('https://unnamed.test/');
        },
      }),
    ],
  });

  const host = await startTestHost({ features: [feature], network });

  const you = host.capability();

  return { ...host, you, lookups, reached, connections, refused, siteOrigin, silentOrigin };
}

test('it refuses a place that a feature never named before it looks up a name, in each hook, a send and a poll', async () => {
  const ctx = await setupTest();

  // the feature keeps the network of this attempt, which is over by the next
  await ctx.you.act('garden.read', { url: `${ctx.siteOrigin}/rows` });

  await waitFor(() => {
    expect(ctx.reached).toStrictEqual(['/rows']);
  });

  await waitForQuiet();

  const tried = await ctx.you.act('garden.try', {});

  const polled = ctx.runWorker('garden.poll');

  await expect(polled).rejects.toMatchObject({
    name: 'PlaceRefusedError',
    place: 'https://unnamed.test',
  });

  // The names a hook got from each way out it tried, all of them refusals.
  const all = Array.from({ length: 5 }, () => 'PlaceRefusedError');

  expect({
    tried,
    lookups: ctx.lookups,
    refused: Object.fromEntries(ctx.refused),
  }).toStrictEqual({
    tried: {
      kind: 'sent',
      actionID: expect.any(String),
      sources: [],
      outcome: { kind: 'failed', reason: expect.stringContaining('the work never named it') },
    },
    lookups: [],
    refused: {
      check: all,
      impact: all,
      describe: all,
      prepare: all,
      apply: all,
      attempt: all,
      record: all,
      poll: all,
    },
  });
});

test('it sends to one service while four sends of the same feature wait for a silent one', async () => {
  const ctx = await setupTest();

  for (const page of ['a', 'b', 'c', 'd', 'e']) {
    await ctx.you.act('garden.read', { url: `${ctx.silentOrigin}/${page}` });
  }

  await waitFor(() => {
    expect(ctx.connections.count).toBe(4);
  });

  const read = await ctx.you.act('garden.read', { url: `${ctx.siteOrigin}/rows` });

  invariant(read.kind === 'sending', `the read ended ${read.kind}`);

  await waitFor(() => {
    expect(ctx.reached).toStrictEqual(['/rows']);
  });

  expect(ctx.connections.count).toBe(4);
});
