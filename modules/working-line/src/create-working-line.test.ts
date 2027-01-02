import { expect, test } from 'bun:test';
import { agent, createModelWords } from '@heynixie/agent';
import type { ThreadToolUse, ThreadToolUses } from '@heynixie/agent';
import { buildFakeFiles, buildScriptedProvider } from '@heynixie/agent/test-utils';
import { allowAll, createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import type { ActionOrigin, SubjectRef } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createWorkingLine } from './create-working-line.ts';
import type { SentLine } from './types.ts';

// The line's own feature on the real kernel and the real asks, beside a garden whose turns the test
// plays by hand.
async function setupTest(scoped = false) {
  const kernelPorts = createKernelPorts();
  const scripted = buildScriptedProvider();
  const sent: SentLine[] = [];

  const turns = new Map<string, ThreadToolUses>();

  const cards: { cause: readonly SubjectRef[] }[] = [];

  const pages = new Map<string, number>();

  // How often the line looked at the cards, what hears each look, and what hears that it reads its
  // words.
  const seen: { checks: number; onCheck: () => void; onWords: () => void } = {
    checks: 0,
    onCheck: () => {},
    onWords: () => {},
  };

  const persona = { fails: false };

  const watching = new Set<() => void>();

  const working = createWorkingLine({
    clock: {
      now: () => testHost.clock.now(),
      sleep: (durationMs, signal) => testHost.clock.sleep(durationMs, signal),
    },
    readToolUses: (_wired, query) => {
      const read = turns.get(query.threadID) ?? { turn: null, calls: [] };

      return Promise.resolve({ ...read, calls: read.calls.slice(-query.limit) });
    },
    pickRunningInput: (_toolName, input) => input,
    readWaitingQuestions: () => {
      seen.checks += 1;

      seen.onCheck();

      return Promise.resolve(cards);
    },
    readPersona: () => {
      seen.onWords();

      return persona.fails
        ? Promise.reject(new Error('the persona is damaged'))
        : Promise.resolve('You speak like a gardener.');
    },
    watchers: {
      read: (threadID) => pages.get(threadID) ?? 0,
      subscribe: (onChange) => {
        watching.add(onChange);

        return () => {
          watching.delete(onChange);
        };
      },
    },
    writeLine: (line) => {
      sent.push(line);
    },
  });

  const kit = defineFeature()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  // The log takes an event only once a projection lists its kind.
  const beds = kit.projection({
    name: 'beds',
    version: 1,
    kinds: ['garden.bed-dug'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const garden = kit.feature({
    projections: [beds],
    operations: {
      'garden.plant': kit.operation({
        description: 'Plants a bed.',
        input: z.strictObject({}),
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
        apply: () => done('planted'),
      }),
    },
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: 'assistant',
    isUserMessage: (id) => id === 'owner',
    operationsFor: () => [],
    isKindNamed: () => true,
    wakeLimit: { times: 20 },
  });

  const account = { type: 'garden.bed', id: 'planter' };
  const scope = { uses: [account], input: { purpose: 'activity' } };

  const small = {
    kind: 'ready',
    provider: 'greenhouse',
    choice: { provider: 'greenhouse', model: 'sprout-1', effort: 'low' },
    profile: null,
    model: 'sprout-1',
    contextWindow: 100_000,
    isPriced: true,
    reaches: [{ origin: 'https://models.garden.test', ...(scoped ? { scope } : {}) }],
    send: () => Promise.reject(new Error('the scripted model sends nothing')),
  } as const;

  const running = agent.create({
    harness: () => scripted.provider,
    model: {
      readModel: () => Promise.resolve(small),
      asks: { readModel: () => Promise.resolve(small) },
    },
    scrubber: { scrubText: (text) => text, scanText: () => null },
    surfaces: [],
    startsLoaded: 'all',
    readContext: () => Promise.resolve([]),
    words: createModelWords({ readZone: () => Promise.resolve('UTC'), files: buildFakeFiles() }),
    files: buildFakeFiles(),
    ownerName: 'Robin',
    appVersion: '2.0.0',
    outage: null,
  });

  const blocked = new Set<string>();

  const testHost = await startTestHost({
    ports: kernelPorts,
    policy: (_wired, input) => {
      if (input.check.kind === 'reach' && blocked.has(input.actor.id)) {
        return Promise.resolve({
          kind: 'deny',
          reason: { text: 'Keep the worker offline', credits: [] },
        });
      }

      return allowAll();
    },
    features: [working.feature, garden],
    services: [service, running],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
  });

  const round = () => testHost.runWorker('workingline.write');

  const useTool = (name: string, threadID = 'bed', origin?: ActionOrigin) => {
    const read = turns.get(threadID);

    invariant(read?.turn, 'a tool runs in a turn');

    const call: ThreadToolUse = {
      seq: read.calls.length,
      turnID: read.turn.turnID,
      atMs: testHost.clock.now(),
      name,
      actionID: null,
      outcome: 'done',
      input: '{}',
      result: 'fine',
    };

    turns.set(threadID, { ...read, calls: [...read.calls, call] });
    working.noteUpdate({ kind: 'call', threadID, turnID: read.turn.turnID, name }, origin);
  };

  return {
    clock: testHost.clock,
    blocked,
    round,
    origin: (allowed: boolean, delegated = false) => {
      const onlyUses = [{ type: account.type, in: allowed ? [account.id] : [] }];
      const work = { caller: 'garden', requesterID: 'owner', audience: ['owner'] };

      return kernelPorts.capability('assistant', [], [account], {
        onlyUses,
        ...(delegated ? { work } : {}),
      }).origin;
    },
    stop: () =>
      testHost.write(garden, (tx) => tx.stopCause({ type: 'garden.bed', id: account.id })),
    sent,
    requests: scripted.requests,
    script: scripted.push,

    startTurn: async (threadID = 'bed') => {
      const startedSeq = await testHost.read(garden, (tx) => tx.readHeadSeq());

      const turnID = `turn-of-${threadID}`;

      turns.set(threadID, {
        turn: { turnID, startedAtMs: testHost.clock.now(), startedSeq },
        calls: [],
      });

      working.noteUpdate({ kind: 'turn-started', threadID, turnID });
    },
    useTool,
    endTurn: (threadID = 'bed') => {
      turns.delete(threadID);

      working.noteUpdate({
        kind: 'turn-ended',
        threadID,
        turnID: `turn-of-${threadID}`,
        outcome: 'finished',
      });
    },

    // Sets how many pages show the thread.
    show: (count: number, threadID = 'bed') => {
      pages.set(threadID, count);

      for (const onChange of watching) {
        onChange();
      }
    },
    raiseCard: (threadID: string) => {
      cards.push({ cause: [{ type: 'threads.thread', id: threadID }] });
    },

    // Forgets an action that has nothing to do with the turn.
    forgetSomething: async () => {
      const planted = await testHost.capability().act('garden.plant', {});

      invariant(planted.kind === 'done', `the planting ended ${planted.kind}`);

      await testHost
        .capability()
        .act('kernel.forget', { subject: { type: 'kernel.action', id: planted.actionID } });
    },

    // Fails each read of the next words from now on.
    breakPersona: () => {
      persona.fails = true;
    },

    // Forgets a bed in one write, which waits for the next look at the cards or the read of the next
    // words to end. So it commits before the step that follows.
    forgetAfterNext: async (step: 'onCheck' | 'onWords') => {
      const dug = await testHost.write(garden, async (tx) => {
        const bed = tx.newSubject('garden.bed');

        await tx.append({
          kind: 'garden.bed-dug',
          subject: bed,

          payload: { note: 'by the wall' },
        });

        return bed;
      });

      const reading = Promise.withResolvers<void>();

      seen[step] = reading.resolve;

      return async () => {
        await reading.promise;

        await testHost.write(garden, (tx) => tx.forget(dug));
      };
    },

    // Waits until the line has looked at the cards that often, which it does before each request and
    // after each answer.
    waitForChecks: (count: number) =>
      waitFor(() => {
        expect(seen.checks).toBe(count);
      }),

    // Waits until that many lines went out.
    waitForLines: (count: number) =>
      waitFor(() => {
        expect(sent).toHaveLength(count);
      }),
    waitForRequests: (count: number) =>
      waitFor(() => {
        expect(scripted.requests).toHaveLength(count);
      }),
  };
}

test('it asks nothing before the first tool of a turn', async () => {
  const ctx = await setupTest();

  ctx.show(1);

  await ctx.startTurn();

  ctx.clock.advance(20_000);

  await ctx.round();

  expect(ctx.requests).toStrictEqual([]);
});

test('it writes a line once a turn is 6 seconds old, from the newest 4 calls', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  for (const name of ['one', 'two', 'three', 'four', 'five']) {
    ctx.useTool(name);
  }

  const dueAtMs = await ctx.round();

  const askedEarly = ctx.requests.length;

  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  expect({
    askedEarly,
    dueAtMs,
    sent: ctx.sent,
    system: ctx.requests[0]?.system,
    messages: ctx.requests[0]?.messages,
    maxTokens: ctx.requests[0]?.maxTokens,
  }).toStrictEqual({
    askedEarly: 0,
    dueAtMs: 6000,
    sent: [{ threadID: 'bed', value: 'Sorting the seeds…' }],
    system: expect.stringMatching(/^You speak like a gardener\.\n\nWrite one short status phrase/u),
    messages: [
      {
        role: 'user',
        text: 'two {} done fine\nthree {} done fine\nfour {} done fine\nfive {} done fine',
      },
    ],
    maxTokens: 256,
  });
});

test('it asks again 15 seconds after the last request, and only about new work', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' }, { text: 'Counting the pots…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.clock.advance(20_000);

  await ctx.round();

  const askedWithNoWork = ctx.requests.length;

  ctx.useTool('count');

  await ctx.round();
  await ctx.waitForLines(2);

  ctx.useTool('water');
  ctx.clock.advance(14_999);

  const dueAtMs = await ctx.round();

  expect({ askedWithNoWork, dueAtMs, requests: ctx.requests.length, sent: ctx.sent }).toStrictEqual(
    {
      askedWithNoWork: 1,
      dueAtMs: 41_000,
      requests: 2,
      sent: [
        { threadID: 'bed', value: 'Sorting the seeds…' },
        { threadID: 'bed', value: 'Counting the pots…' },
      ],
    },
  );
});

test('it asks nothing while no page shows the thread', async () => {
  const ctx = await setupTest();

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();

  expect(ctx.requests).toStrictEqual([]);
});

test('it sends the line again to a page that comes later, with no new request', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.show(2);

  await ctx.round();
  await ctx.round();

  expect({ requests: ctx.requests.length, sent: ctx.sent }).toStrictEqual({
    requests: 1,
    sent: [
      { threadID: 'bed', value: 'Sorting the seeds…' },
      { threadID: 'bed', value: 'Sorting the seeds…' },
    ],
  });
});

test('it keeps the line while no page shows the thread, and sends it to the page that returns', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.show(0);

  await ctx.round();

  ctx.show(1);

  await ctx.round();

  expect({ requests: ctx.requests.length, sent: ctx.sent }).toStrictEqual({
    requests: 1,
    sent: [
      { threadID: 'bed', value: 'Sorting the seeds…' },
      { threadID: 'bed', value: 'Sorting the seeds…' },
    ],
  });
});

test('it ends the request when the last page leaves, and asks nothing about the same work on its return', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Sorting the seeds…', gate: gate.promise });
  ctx.show(2);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForRequests(1);

  ctx.show(0);
  gate.resolve();
  ctx.show(1);
  ctx.clock.advance(20_000);

  await ctx.round();

  expect({ requests: ctx.requests.length, sent: ctx.sent }).toStrictEqual({
    requests: 1,
    sent: [],
  });
});

test('it takes the line away when a card of the thread waits, and leaves other threads alone', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' }, { text: 'Raking the path…' });
  ctx.show(1);
  ctx.show(1, 'path');

  await ctx.startTurn();
  await ctx.startTurn('path');

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.useTool('rake', 'path');

  await ctx.round();
  await ctx.waitForLines(2);

  ctx.raiseCard('bed');

  await ctx.round();

  expect(ctx.sent).toStrictEqual([
    { threadID: 'bed', value: 'Sorting the seeds…' },
    { threadID: 'path', value: 'Raking the path…' },
    { threadID: 'bed', value: null },
  ]);
});

test('it shows a line again in the turn after a forget', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');

  await ctx.forgetSomething();
  await ctx.round();

  ctx.endTurn();

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  expect(ctx.sent).toStrictEqual([{ threadID: 'bed', value: 'Sorting the seeds…' }]);
});

test('it takes the line away while a slow request is out, once a card waits', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Sorting the seeds…' }, { text: 'Counting the pots…', gate: gate.promise });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.useTool('count');
  ctx.clock.advance(15_000);

  await ctx.round();
  await ctx.waitForRequests(2);

  ctx.raiseCard('bed');

  await ctx.round();

  gate.resolve();

  await ctx.round();

  expect(ctx.sent).toStrictEqual([
    { threadID: 'bed', value: 'Sorting the seeds…' },
    { threadID: 'bed', value: null },
  ]);
});

test('it keeps the answer of a request that was out when something was forgotten', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Sorting the seeds…' }, { text: 'Counting the pots…', gate: gate.promise });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.useTool('count');
  ctx.clock.advance(15_000);

  await ctx.round();
  await ctx.waitForRequests(2);
  await ctx.forgetSomething();

  // The answer lands after the forget and before the next round.
  gate.resolve();

  await ctx.waitForLines(2);
  await ctx.round();

  expect(ctx.sent).toStrictEqual([
    { threadID: 'bed', value: 'Sorting the seeds…' },
    { threadID: 'bed', value: 'Counting the pots…' },
  ]);
});

test('it still shows a line from words forgotten just before the request started', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' }, { text: 'Counting the pots…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.useTool('count');
  ctx.clock.advance(15_000);

  const forget = await ctx.forgetAfterNext('onWords');

  await Promise.all([forget(), ctx.round()]);
  await ctx.waitForChecks(4);
  await ctx.round();

  expect({ requests: ctx.requests.length, sent: ctx.sent }).toStrictEqual({
    requests: 2,
    sent: [
      { threadID: 'bed', value: 'Sorting the seeds…' },
      { threadID: 'bed', value: 'Counting the pots…' },
    ],
  });
});

test('it keeps asking when something is forgotten just before it reads the words', async () => {
  const ctx = await setupTest();

  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  const forget = await ctx.forgetAfterNext('onCheck');

  ctx.script({ text: 'Sorting the seeds…' });

  await Promise.all([forget(), ctx.round()]);

  // A few more writes, so a request that was on its way has gone out.
  await ctx.forgetSomething();
  await ctx.waitForLines(1);

  expect(ctx.sent).toStrictEqual([{ threadID: 'bed', value: 'Sorting the seeds…' }]);
});

test('it takes an older line away when the next request fails', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.breakPersona();
  ctx.useTool('count');
  ctx.clock.advance(15_000);

  await ctx.round();
  await ctx.waitForLines(2);

  expect(ctx.sent.at(-1)).toStrictEqual({ threadID: 'bed', value: null });
});

test('it drops a line that arrives after the turn ended', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Sorting the seeds…', gate: gate.promise });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForRequests(1);

  ctx.endTurn();
  gate.resolve();

  await ctx.round();

  expect(ctx.sent).toStrictEqual([]);
});

test('it takes the line away when the turn ends', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Sorting the seeds…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForLines(1);

  ctx.endTurn();

  expect(ctx.sent.at(-1)).toStrictEqual({ threadID: 'bed', value: null });
});

test('it gives up on a model that takes over 10 seconds, and asks again about new work', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Sorting the seeds…', gate: gate.promise }, { text: 'Counting the pots…' });
  ctx.show(1);

  await ctx.startTurn();

  ctx.useTool('sort');
  ctx.clock.advance(6000);

  await ctx.round();
  await ctx.waitForRequests(1);

  ctx.clock.advance(10_000);

  // the ask waits a while for what the cut request used
  ctx.clock.advance(6000);
  ctx.useTool('count');

  await waitFor(async () => {
    await ctx.round();

    expect(ctx.requests).toHaveLength(2);
  });

  await ctx.waitForLines(1);

  expect(ctx.sent).toStrictEqual([{ threadID: 'bed', value: 'Counting the pots…' }]);
});

test.each(['missing', 'limited', 'stopped', 'allowed'] as const)(
  'it obeys the turn’s own grant for a background line when the caller is %s',
  async (state) => {
    const ctx = await setupTest(true);

    ctx.script({ text: 'Labelling the planters' });
    ctx.show(1);

    await ctx.startTurn();

    const origin = state === 'missing' ? undefined : ctx.origin(state !== 'limited');

    ctx.useTool('sort', 'bed', origin);

    if (state === 'stopped') {
      await ctx.stop();
    }

    ctx.clock.advance(6000);

    await ctx.round();

    await waitForQuiet();

    const expected = state === 'allowed' ? 1 : 0;

    expect(ctx.requests).toHaveLength(expected);
    expect(ctx.sent).toHaveLength(expected);
  },
);

test.each([
  { delegated: false, blocked: 'system/workingline' },
  { delegated: true, blocked: 'system/workingline' },
  { delegated: true, blocked: 'assistant' },
  { delegated: true, blocked: null },
])(
  'it checks a question without an account when delegated is $delegated and the rule blocks $blocked',
  async (row) => {
    const ctx = await setupTest();

    if (row.blocked !== null) {
      ctx.blocked.add(row.blocked);
    }

    ctx.script({ text: 'Checking the leaves' });
    ctx.show(1);

    await ctx.startTurn();

    ctx.useTool('sort', 'bed', ctx.origin(true, row.delegated));
    ctx.clock.advance(6000);

    await ctx.round();

    await waitForQuiet();

    const expected = row.blocked === null ? 1 : 0;

    expect(ctx.requests).toHaveLength(expected);
  },
);
