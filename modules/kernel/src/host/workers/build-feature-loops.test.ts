import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { createTestPassNetwork } from '../../test-utils/create-test-pass-network.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { ActionResult, Ruling } from '../../types.ts';

async function setupTest(options: { workers?: 'running' } = {}) {
  const kit = defineFeature<object>()({
    name: 'mail',
    subjects: { letter: { shortIDPrefix: 'ltr', forget: 'plain' } },
    migrations: [],
  });

  const file = kit.operation({
    description: 'Files a letter.',
    input: z.object({}),
    output: z.object({ letterID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'File a letter.', fields: [] }),
    apply: (tx) => Promise.resolve(done({ letterID: tx.newSubject('mail.letter').id })),
  });

  type Mail = Parameters<typeof kit.worker>[0];

  const net = createTestPassNetwork();
  const letter = { type: 'mail.letter', id: 'letter-1' } as const;
  const rounds: number[] = [];

  // What the poll names, and what it does each round.
  const poll: { reaches: NonNullable<Mail['reaches']>; work: Mail['work'] } = {
    reaches: () => [{ origin: 'https://mail.example' }],
    work: async (context) => {
      await context.network.fetch('https://mail.example/changes');
    },
  };

  const rules: { kind: Ruling['kind']; refused?: string } = { kind: 'allow' };

  const mail = kit.feature({
    operations: { 'mail.file': file },
    projections: [
      {
        name: 'mail-moves',
        version: 1,
        kinds: ['mail.moved'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      },
    ],
    workers: [
      kit.worker({
        name: 'poll',
        everyMs: 30_000,
        backOffMs: { first: 60_000, longest: 3_600_000 },
        reaches: (tx) => poll.reaches(tx),
        work: (context) => {
          rounds.push(context.atMs);

          return poll.work(context);
        },
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [mail],
    network: net.network,
    ...options,
    policy: (_wired, input) => {
      const denied = input.impact.uses?.some((use) => use.id === rules.refused);
      const ruling = denied === true ? 'deny' : rules.kind;

      return Promise.resolve({
        kind: input.check.kind === 'reach' ? ruling : 'allow',
        reason: { text: 'as the test says', credits: [] },
      });
    },
  });

  return {
    ...testHost,
    net,
    mail,
    letter,
    rounds,
    poll,
    rules,

    // Moves the clock in steps, and lets each round that falls due end.
    advanceBy: async (totalMs: number) => {
      for (let passedMs = 0; passedMs < totalMs; passedMs += 30_000) {
        testHost.clock.advance(30_000);

        await waitForQuiet();
      }
    },
    readRulings: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const rows = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_reach_rulings')
          .select('ruling')
          .execute();

        return rows.map((row) => row.ruling);
      }),
    readOnceKeys: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const actions = await KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_actions')
          .select('once_key')
          .execute();

        return actions.map((action) => action.once_key);
      }),
    countEvents: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const events = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('seq')
          .execute();

        return events.length;
      }),
  };
}

test('it gives a round the network of the places it names', async () => {
  const ctx = await setupTest();

  await ctx.runWorker('mail.poll');

  expect(ctx.net.requests).toStrictEqual(['https://mail.example/changes']);
});

test('it cuts off the network of a round that has ended', async () => {
  const ctx = await setupTest();

  const kept: { send: (() => Promise<Response>) | null } = { send: null };

  ctx.poll.work = (context) => {
    kept.send = () => context.network.fetch('https://mail.example/changes');

    return Promise.resolve();
  };

  await ctx.runWorker('mail.poll');

  invariant(kept.send !== null, 'the round ran');

  await expect(kept.send()).rejects.toMatchObject({ name: 'PlaceRefusedError' });
});

test('it reaches nothing from a round while a restored store waits for the user', async () => {
  const ctx = await setupTest();

  const seen: unknown[] = [];

  ctx.poll.work = async (context) => {
    try {
      await context.network.fetch('https://mail.example/changes');
    } catch (error) {
      seen.push(error);
    }
  };

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });
  await ctx.runWorker('mail.poll');

  expect(ctx.net.requests).toBeEmpty();
});

test('it waits longer after each failed round, and as at first once one succeeds', async () => {
  const ctx = await setupTest({ workers: 'running' });

  const healthy = ctx.poll.work;

  ctx.poll.work = () => Promise.reject(new Error('the mailbox is shut'));

  await waitForQuiet();

  await ctx.advanceBy(450_000);

  // The fourth round, at 420 seconds, succeeds, and the one after it fails again.
  ctx.poll.work = healthy;

  await ctx.advanceBy(450_000);

  const beforeFailingAgain = ctx.rounds.length;

  ctx.poll.work = () => Promise.reject(new Error('the mailbox is shut'));

  await ctx.advanceBy(90_000);

  expect({
    first: ctx.rounds.slice(0, 5),
    again: ctx.rounds.slice(beforeFailingAgain),
  }).toStrictEqual({
    first: [0, 60_000, 180_000, 420_000, 900_000],
    again: [930_000, 990_000],
  });
});

test('it waits the hour that a service named after a failed round', async () => {
  const ctx = await setupTest({ workers: 'running' });

  ctx.poll.work = () =>
    Promise.reject(
      new SendRefusedError('busy', { changed: 'nothing', canClear: true, retryAfterMs: 3_600_000 }),
    );

  await waitForQuiet();

  ctx.clock.advance(3_599_999);

  await waitForQuiet();

  const before = [...ctx.rounds];

  ctx.clock.advance(1);

  await waitForQuiet();

  expect({ before, after: ctx.rounds }).toStrictEqual({ before: [0], after: [0, 3_600_000] });
});

test('it cuts off a request of a round that gets no byte for a minute', async () => {
  const ctx = await setupTest();

  ctx.net.answers.set('https://mail.example', 'silent');

  const round = ctx.runWorker('mail.poll');

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await expect(round).rejects.toThrowWithMessage(Error, 'the service sent nothing for 60 seconds');
});

test('it cuts off a reply that goes silent halfway', async () => {
  const ctx = await setupTest();

  ctx.net.answers.set(
    'https://mail.example',
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => {
            controller.enqueue(new TextEncoder().encode('half'));
          },
        }),
      ),
  );

  ctx.poll.work = async (context) => {
    const reply = await context.network.fetch('https://mail.example/changes');

    await reply.text();
  };

  const round = ctx.runWorker('mail.poll');

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await expect(round).rejects.toThrowWithMessage(Error, 'the service sent nothing for 60 seconds');
});

test('it adds no event in an idle round', async () => {
  const ctx = await setupTest();

  await ctx.runWorker('mail.poll');

  const first = await ctx.readKindPayloads('kernel.reach-ruled');
  const seq = await ctx.countEvents();

  await ctx.runWorker('mail.poll');

  expect({ ruled: first.length, added: (await ctx.countEvents()) - seq }).toStrictEqual({
    ruled: 1,
    added: 0,
  });
});

test('it acts once for a key, however many rounds use it', async () => {
  const ctx = await setupTest();

  const results: ActionResult[] = [];

  ctx.poll.work = async (context) => {
    const result = await context.act('mail.file', {}, { once: 'letter-1' });

    results.push(result);
  };

  await ctx.runWorker('mail.poll');
  await ctx.runWorker('mail.poll');

  const [first, second] = results;

  invariant(first !== undefined && 'actionID' in first, 'the first round acted');
  invariant(second !== undefined && 'actionID' in second, 'the second round acted');

  expect(second.actionID).toBe(first.actionID);
});

test('it refuses the action of a round whose cause the user stopped', async () => {
  const ctx = await setupTest();

  const results: ActionResult[] = [];

  ctx.poll.work = async (context) => {
    const result = await context.act('mail.file', {}, { cause: [ctx.letter] });

    results.push(result);
  };

  await ctx.write(ctx.mail, (tx) => tx.stopCause(ctx.letter));
  await ctx.runWorker('mail.poll');

  expect(results).toStrictEqual([{ kind: 'revoked', cause: ctx.letter }]);
});

test('it refuses an action whose cause is of a type that nothing declares', async () => {
  const ctx = await setupTest();

  ctx.poll.work = async (context) => {
    await context.act('mail.file', {}, { cause: [{ type: 'garden.bed', id: 'bed-1' }] });
  };

  await expect(ctx.runWorker('mail.poll')).rejects.toThrow(
    'the cause type garden.bed is not declared',
  );
});

test('it asks the rules again within a minute, so a deny stops a poll', async () => {
  const ctx = await setupTest({ workers: 'running' });

  await waitForQuiet();

  ctx.rules.kind = 'deny';

  await ctx.advanceBy(90_000);

  const rulings = await ctx.readRulings();

  // The rounds go on at their own interval, because a refused place is no failure.
  expect({
    rounds: ctx.rounds,
    requests: ctx.net.requests.length,
    rulings,
  }).toStrictEqual({
    rounds: [0, 30_000, 60_000, 90_000],
    requests: 1,
    rulings: ['deny'],
  });
});

test('it keeps the key of an action out of the clear part of the store', async () => {
  const ctx = await setupTest();

  ctx.poll.work = async (context) => {
    await context.act('mail.file', {}, { once: 'https://mail.example/letters/7' });
  };

  await ctx.runWorker('mail.poll');

  const keys = await ctx.readOnceKeys();

  expect(keys).toStrictEqual([expect.stringMatching(/^system\/mail\/[\da-f]+$/u)]);
});

test('it keeps the place in a ruling after the source is forgotten', async () => {
  const ctx = await setupTest();

  const written = await ctx.write(ctx.mail, async (tx) => {
    const subject = tx.newSubject('mail.letter');

    const event = await tx.append({
      kind: 'mail.moved',
      subject,
      clear: {},

      payload: { origin: 'https://mail.example' },
    });

    return { subject, eventID: event.eventID };
  });

  ctx.poll.reaches = async (tx) => {
    await tx.readPayload(written.eventID);

    return [{ origin: 'https://mail.example' }];
  };

  await ctx.runWorker('mail.poll');
  await ctx.write(ctx.mail, (tx) => tx.forget(written.subject));

  const payloads = await ctx.readKindPayloads('kernel.reach-ruled');

  expect(payloads).toMatchObject([{ kind: 'present' }]);
});

test('it counts no failure for a place that the rules refuse, when a round names its failures', async () => {
  const ctx = await setupTest({ workers: 'running' });

  ctx.rules.kind = 'deny';

  ctx.poll.work = async (context) => {
    const asked = await Promise.allSettled([context.network.fetch('https://mail.example/changes')]);

    return {
      nextAtMs: null,
      failures: asked.flatMap((answer): readonly unknown[] =>
        answer.status === 'rejected' ? [answer.reason] : [],
      ),
    };
  };

  await ctx.advanceBy(120_000);

  const status = await ctx.capability().act('kernel.status', {});

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [],
      failing: [],
      leftOut: [],
      refusedPlaces: [
        {
          work: 'mail.poll',
          origin: 'https://mail.example',
          reason: 'as the test says',
          sinceMs: expect.any(Number),
        },
      ],
    },
  });
});

test('it separates scoped reaches at the same site and closes them at the end of the round', async () => {
  const ctx = await setupTest();

  const origin = 'https://mail.example';

  const reach = (id: string) => ({
    origin,
    scope: { uses: [{ type: 'mail.letter', id }], input: { id } },
  });

  const kept: { send?: () => Promise<Response> } = {};

  ctx.rules.refused = 'east';
  ctx.poll.reaches = () => [reach('west'), reach('east')];

  ctx.poll.work = async (context) => {
    await expect(context.network.fetch(`${origin}/plain`)).rejects.toMatchObject({
      name: 'PlaceRefusedError',
    });

    const west = context.networkFor(reach('west'));
    const east = context.networkFor(reach('east'));

    invariant(west !== null && east !== null);

    expect(context.networkFor(reach('late'))).toBeNull();

    kept.send = () => west.fetch(`${origin}/west`);

    await kept.send();

    await expect(east.fetch(`${origin}/east`)).rejects.toMatchObject({ name: 'RuledOutError' });
  };

  await ctx.runWorker('mail.poll');

  const count = await ctx.countEvents();

  await ctx.runWorker('mail.poll');

  expect(ctx.net.requests).toStrictEqual([`${origin}/west`, `${origin}/west`]);

  const rulings = await ctx.readRulings();
  const events = await ctx.countEvents();

  expect(rulings.toSorted()).toStrictEqual(['allow', 'deny']);
  expect(events).toBe(count);

  invariant(kept.send !== undefined);

  await expect(kept.send()).rejects.toMatchObject({ name: 'PlaceRefusedError' });
});

test('it remembers when one scoped refusal began until the worker stops naming that account', async () => {
  const ctx = await setupTest();

  const origin = 'https://mail.example';

  const reaches = ['east', 'west'].map((id) => ({
    origin,
    scope: { uses: [{ type: 'mail.letter', id }], input: { id } },
  }));

  ctx.poll.reaches = () => reaches;
  ctx.poll.work = () => Promise.resolve();
  ctx.rules.refused = 'east';

  await ctx.runWorker('mail.poll');

  ctx.clock.advance(30_000);
  reaches.reverse();

  await ctx.runWorker('mail.poll');

  const still = await ctx.capability().act('kernel.status', {});

  ctx.poll.reaches = () => reaches.slice(0, 1);

  await ctx.runWorker('mail.poll');

  const cleared = await ctx.capability().act('kernel.status', {});

  expect(still).toMatchObject({ kind: 'done', value: { refusedPlaces: [{ sinceMs: 0, origin }] } });
  expect(cleared).toMatchObject({ kind: 'done', value: { refusedPlaces: [] } });
});
