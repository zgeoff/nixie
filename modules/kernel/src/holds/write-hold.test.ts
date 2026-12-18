import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { WriteTx } from '../types.ts';
import { buildTestPump } from './test-utils/build-test-pump.ts';
import type { PumpOutside, PumpScope } from './test-utils/build-test-pump.ts';

async function setupTest() {
  const job = { type: 'pump.job', id: 'job-1' } as const;
  const engine = { type: 'pump.engine', id: 'engine-1' } as const;

  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    retry: { kind: 'never' },
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const asks = new Set<string>();

  const build = () => buildTestPump(outside);
  const pump = build();

  const first = await startTestHost({
    features: [pump],
    workers: 'running',
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.check.kind === 'new' && asks.has(input.operation) ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },
      }),
  });

  const running = { host: first };

  const inPump = (work: (tx: WriteTx<PumpScope>) => Promise<void>) =>
    running.host.write(pump, work);

  // As any feature records the work it starts.
  await inPump(async (tx) => {
    await tx.append({ kind: 'pump.job-opened', subject: job });
  });

  const readCard = async () => {
    const asked = await running.host.capability().act('kernel.questions', { state: 'open' });

    const question = asked.kind === 'done' ? asked.value[0] : undefined;

    if (question?.description.kind !== 'drawn') {
      return null;
    }

    return { questionID: question.id, seenDescriptionVersion: question.description.version };
  };

  return {
    job,
    engine,
    outside,
    clock: first.clock,
    askAbout: (operation: string) => {
      asks.add(operation);
    },
    hold: (subject: typeof job | typeof engine, reason: string) =>
      inPump((tx) => tx.hold(subject, reason)),
    holdOn: (on: 'job' | 'engine' | 'everything') => {
      if (on === 'everything') {
        return running.host.capability().act('kernel.pause', {});
      }

      const subject = on === 'job' ? job : engine;

      return inPump((tx) => tx.hold(subject, 'taken'));
    },
    release: (subject: typeof job | typeof engine, reason: string) =>
      inPump((tx) => tx.release(subject, reason)),
    act: (operation: 'pump.water' | 'pump.sow', bed: string) =>
      running.host.capability(undefined, { cause: [job] }).act(operation, { bed }),
    pause: () => running.host.capability().act('kernel.pause', {}),
    resume: () => running.host.capability().act('kernel.resume', {}),
    letJobThrough: () => running.host.capability().act('kernel.resume', { only: job }),
    readHolds: async () => {
      const read = await running.host.capability().act('kernel.status', {});

      return read.kind === 'done' ? read.value.holds.map((hold) => hold.reason) : [];
    },
    answer: async (choice: 'approve' | 'reject') => {
      const card = await readCard();

      if (card === null) {
        throw new Error('no question is open');
      }

      const answered = await running.host.capability().act('kernel.answer', { choice, ...card });

      return answered.kind === 'done' ? answered.value : answered;
    },
    readCard,
    readSends: async () => {
      const page = await running.host.capability().act('kernel.activity', {});

      return page.kind === 'done'
        ? page.value.records.flatMap((record) => record.sends.map((send) => send.outcome))
        : [];
    },

    // Every loop has nothing left to do at this time.
    settle: async () => {
      for (let turn = 0; turn < 25; turn += 1) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });

        await running.host.read(pump, () => Promise.resolve());
      }
    },
    restart: async () => {
      running.host = await running.host.restart([build()]);
    },
  };
}

test('it keeps a send of held work waiting, and sends it once the hold is lifted', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job, 'limit');
  await ctx.act('pump.water', 'peas');
  await ctx.settle();

  const before = [...ctx.outside.watered];

  await ctx.release(ctx.job, 'limit');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  expect(before).toStrictEqual([]);
});

test('it waits for the last of two holds', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job, 'limit');
  await ctx.hold(ctx.job, 'frost');
  await ctx.act('pump.water', 'peas');
  await ctx.release(ctx.job, 'limit');
  await ctx.settle();

  const before = [...ctx.outside.watered];

  await ctx.release(ctx.job, 'frost');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  expect(before).toStrictEqual([]);
});

test('it records the answer of an attempt that was out when the hold landed', async () => {
  const ctx = await setupTest();

  const reply = Promise.withResolvers<string>();

  ctx.outside.water = () => reply.promise;

  await ctx.act('pump.water', 'peas');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  await ctx.pause();

  reply.resolve('watered peas');

  await ctx.settle();

  const sends = await ctx.readSends();

  expect(sends).toStrictEqual(['done']);
});

test.each([
  { name: 'a hold on its own work', on: 'job', expected: ['peas', 'peas'] },
  { name: 'a hold on what it uses', on: 'engine', expected: ['peas'] },
  { name: 'a pause of all of nixie', on: 'everything', expected: ['peas'] },
] as const)('it tries a refused send again as $name allows', async (row) => {
  const ctx = await setupTest();

  ctx.outside.water = (_bed, attempt) =>
    attempt === 1 ? Promise.reject(new Error('busy')) : Promise.resolve('watered');

  await ctx.act('pump.water', 'peas');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  await ctx.settle();
  await ctx.holdOn(row.on);

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect(ctx.outside.watered).toStrictEqual([...row.expected]);
});

test('it keeps an approval of held work, and runs it once when the hold is lifted', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  ctx.outside.expiresAtMs = 5000;

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');

  const answer = await ctx.answer('approve');

  // Past the question's own time, which an approval given in time outlives.
  ctx.clock.advance(60_000);

  await ctx.settle();

  const before = [...ctx.outside.sown];

  await ctx.release(ctx.job, 'limit');

  await waitFor(() => {
    expect(ctx.outside.sown).toStrictEqual(['beans']);
  });

  await ctx.settle();

  const card = await ctx.readCard();

  expect({ answer, before, sown: ctx.outside.sown, card }).toStrictEqual({
    answer: {
      kind: 'kept',
      by: [{ subject: ctx.job, reason: 'pump.limit', sinceMs: expect.any(Number) }],
    },
    before: [],
    sown: ['beans'],
    card: null,
  });
});

test('it keeps an approval of an action that uses something held, and runs it once when that is released', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.engine, 'taken');

  const answer = await ctx.answer('approve');

  await ctx.settle();

  const before = [...ctx.outside.sown];

  await ctx.release(ctx.engine, 'taken');

  await waitFor(() => {
    expect(ctx.outside.sown).toStrictEqual(['beans']);
  });

  expect({ answer, before }).toStrictEqual({
    answer: {
      kind: 'kept',
      by: [{ subject: ctx.engine, reason: 'pump.taken', sinceMs: expect.any(Number) }],
    },
    before: [],
  });
});

test('it runs a kept approval after a restart', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.pause();
  await ctx.answer('approve');
  await ctx.restart();
  await ctx.settle();

  const before = [...ctx.outside.sown];

  await ctx.resume();

  await waitFor(() => {
    expect(ctx.outside.sown).toStrictEqual(['beans']);
  });

  expect(before).toStrictEqual([]);
});

test('it asks again when the card changed while the approval was kept', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  ctx.outside.sentence = 'Tend twice';

  await ctx.release(ctx.job, 'limit');
  await ctx.settle();

  const card = await ctx.readCard();

  expect({ sown: ctx.outside.sown, isOpen: card !== null }).toStrictEqual({
    sown: [],
    isOpen: true,
  });
});

test('it lets the user reject after approving held work', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  const rejected = await ctx.answer('reject');

  await ctx.release(ctx.job, 'limit');
  await ctx.settle();

  expect(rejected).toMatchObject({ kind: 'answered', result: { kind: 'rejected' } });
  expect(ctx.outside.sown).toStrictEqual([]);
});

test('it ends what an approval had begun when the hold landed', async () => {
  const ctx = await setupTest();

  const ready = Promise.withResolvers<void>();
  const begun = Promise.withResolvers<void>();

  ctx.askAbout('pump.sow');

  ctx.outside.prepare = () => {
    begun.resolve();

    return ready.promise;
  };

  await ctx.act('pump.sow', 'beans');

  const answering = ctx.answer('approve');

  await begun.promise;

  await ctx.hold(ctx.job, 'limit');

  ready.resolve();

  const answer = await answering;

  expect(answer).toMatchObject({ kind: 'answered', result: { kind: 'done' } });
});

test('it lets one piece of work go on while the rest is paused', async () => {
  const ctx = await setupTest();

  await ctx.pause();
  await ctx.act('pump.water', 'peas');
  await ctx.letJobThrough();

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual(['kernel.paused']);
});

test('it starts no worker while nixie is paused, and starts it at once when resumed', async () => {
  const ctx = await setupTest();

  await ctx.settle();
  await ctx.pause();

  const before = ctx.outside.rounds.length;

  ctx.clock.advance(3_600_000);

  await ctx.settle();

  const during = ctx.outside.rounds.length;

  await ctx.resume();

  await waitFor(() => {
    expect(ctx.outside.rounds.length).toBe(before + 1);
  });

  expect(during).toBe(before);
});
