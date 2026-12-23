import { expect, test } from 'bun:test';
import { pick } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { SubjectRef } from '../core-tier/types.ts';
import { buildTestPump } from '../holds/test-utils/build-test-pump.ts';
import type { PumpOutside } from '../holds/test-utils/build-test-pump.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { PolicyInput, Ruling, ServiceContext } from '../types.ts';

async function setupTest() {
  const job = { type: 'pump.job', id: 'job-1' } as const;
  const engine = { type: 'pump.engine', id: 'engine-1' } as const;
  const held: { context: ServiceContext | null } = { context: null };

  // What the policy says of each new call, and of each attempt to send one.
  const rule: { kind: Ruling['kind']; ofAttempts: Ruling['kind'] } = {
    kind: 'ask',
    ofAttempts: 'allow',
  };

  const pickRuling = (check: PolicyInput['check']['kind']): Ruling['kind'] =>
    match(check)
      .with('new', () => rule.kind)
      .with('attempt', () => rule.ofAttempts)
      .with('answer', 'reach', () => 'allow' as const)
      .exhaustive();

  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const buildService = () =>
    buildTestService({
      key: 'crew',
      start: (_uses, context) => {
        held.context = context;

        return {};
      },
    }).service;

  const pump = buildTestPump(outside);

  const first = await startTestHost({
    features: [pump],
    services: [buildService()],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation.startsWith('pump.') ? pickRuling(input.check.kind) : 'allow',
        reason: { text: 'as set', credits: [] },
      }),
  });

  const running = { host: first };

  const readOpenQuestions = async () => {
    const asked = await running.host.capability().act('kernel.questions', { state: 'open' });

    invariant(asked.kind === 'done', `the questions read ended ${asked.kind}`);

    return asked.value;
  };

  // The card with a short ID, or the first open one.
  const readCard = async (shortID?: string) => {
    const questions = await readOpenQuestions();

    const question = questions.find((open) => shortID === undefined || open.shortID === shortID);

    invariant(question?.description.kind === 'drawn', 'the question is open');

    return {
      shortID: question.shortID,
      questionID: question.id,
      seenDescriptionVersion: question.description.version,
    };
  };

  // A capability for the job's work in a run, or for the job alone.
  const grant = (runID: string | null) => {
    invariant(held.context !== null, 'the service started');

    const run: SubjectRef | null = runID === null ? null : { type: 'pump.engine', id: runID };
    const cause = run === null ? [job] : [job, run];

    return held.context.capability(
      running.host.capability().actor.id,
      ['pump.sow', 'pump.water'],
      cause,
      { run },
    );
  };

  return {
    rule,
    outside,
    clock: first.clock,
    grant,
    sow: (runID: string | null, bed: string, options: { readonly once?: string } = {}) =>
      grant(runID).actByName('pump.sow', { bed }, options),
    water: (runID: string, bed: string) => grant(runID).actByName('pump.water', { bed }),
    readOpenCount: async () => {
      const questions = await readOpenQuestions();

      return questions.length;
    },
    reject: async (asked?: string) => {
      const { shortID, ...card } = await readCard(asked);

      await running.host.capability().act('kernel.answer', { ...card, choice: 'reject' });

      return shortID;
    },
    approve: async () => {
      const { shortID: _, ...card } = await readCard();

      await running.host.capability().act('kernel.answer', { ...card, choice: 'approve' });
    },
    readSowRecords: async () => {
      const activity = await running.host.capability().act('kernel.activity', {});

      invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

      return activity.value.records
        .filter((record) => record.operation === 'pump.sow')
        .map((record) => pick(record, ['result', 'earlierShortID']));
    },
    putOff: async (laterUntilMs: number) => {
      const { shortID: _, ...card } = await readCard();

      await running.host.capability().act('kernel.answer', {
        ...card,
        choice: 'later',
        laterUntilMs,
      });
    },
    withdraw: () => running.host.write(pump, (tx) => tx.withdrawQuestions(engine)),
    runDue: () => running.host.runWorker('kernel.due'),
    openJob: () =>
      running.host.write(pump, async (tx) => {
        await tx.append({ kind: 'pump.job-opened', subject: job });
      }),
    forgetJob: () => running.host.write(pump, (tx) => tx.forget(job)),
    restart: async () => {
      running.host = await running.host.restart([buildTestPump(outside)], [buildService()]);
    },
  };
}

test('it rejects each repeat of a call the user rejected in the run, names that question and asks nothing', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');

  const shortID = await ctx.reject();
  const second = await ctx.sow('run-1', 'peas');
  const third = await ctx.sow('run-1', 'peas');
  const openCount = await ctx.readOpenCount();

  const rejected = {
    kind: 'rejected' as const,
    actionID: expect.any(String),
    byActorID: 'owner',
    earlierShortID: shortID,
  };

  expect({ second, third, openCount }).toStrictEqual({
    second: rejected,
    third: rejected,
    openCount: 0,
  });
});

test.each([
  { name: 'newer', order: [0, 1] },
  { name: 'older', order: [1, 0] },
] as const)(
  'it names the $name of two questions rejected at one time when that one came last',
  async (row) => {
    const ctx = await setupTest();

    const asked = [await ctx.sow('run-1', 'peas'), await ctx.sow('run-1', 'peas')].map((result) => {
      invariant(result.kind === 'asked', `the call ended ${result.kind}`);

      return result.shortID;
    });

    await ctx.reject(asked[row.order[0]]);

    const last = await ctx.reject(asked[row.order[1]]);
    const result = await ctx.sow('run-1', 'peas');

    expect(result).toMatchObject({ kind: 'rejected', earlierShortID: last });
  },
);

test('it gives the activity the question that a repeat was rejected for, and none for the first call', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');

  const shortID = await ctx.reject();

  await ctx.sow('run-1', 'peas');

  const records = await ctx.readSowRecords();

  expect(records).toStrictEqual([
    { result: 'rejected' },
    { result: 'rejected', earlierShortID: shortID },
  ]);
});

test.each([
  { name: 'other input', runID: 'run-1', bed: 'beans' },
  { name: 'the next run', runID: 'run-2', bed: 'peas' },
  { name: 'work with no run', runID: null, bed: 'peas' },
])('it asks after a rejection for $name', async (row) => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.reject();

  const result = await ctx.sow(row.runID, row.bed);

  expect(result.kind).toBe('asked');
});

test('it asks again in the run for a call the user approved there', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.approve();

  const result = await ctx.sow('run-1', 'peas');

  expect(result.kind).toBe('asked');
});

test('it asks again in work with no run for a call the user rejected there', async () => {
  const ctx = await setupTest();

  await ctx.sow(null, 'peas');
  await ctx.reject();

  const result = await ctx.sow(null, 'peas');

  expect(result.kind).toBe('asked');
});

test('it gives a repeat of the same key the question the first repeat named', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');

  const shortID = await ctx.reject();
  const refused = await ctx.sow('run-1', 'peas', { once: 'call-2' });
  const replayed = await ctx.sow('run-1', 'peas', { once: 'call-2' });

  expect(refused).toMatchObject({ kind: 'rejected', earlierShortID: shortID });
  expect(replayed).toStrictEqual(refused);
});

test('it keeps the rejection for a capability narrowed from the run', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.reject();

  const narrowed = ctx.grant('run-1').narrowByName(['pump.sow'], []);

  const result = await narrowed.actByName('pump.sow', { bed: 'peas' });

  expect(result.kind).toBe('rejected');
});

type LaterSeed = (ctx: Awaited<ReturnType<typeof setupTest>>) => Promise<unknown>;

test.each([
  { name: 'a restart', happen: ((ctx) => ctx.restart()) satisfies LaterSeed },
  {
    name: 'a forget of another subject of the cause',
    happen: ((ctx) => ctx.forgetJob()) satisfies LaterSeed,
  },
])('it keeps the rejection after $name', async (row) => {
  const ctx = await setupTest();

  await ctx.openJob();
  await ctx.sow('run-1', 'peas');

  const shortID = await ctx.reject();

  await row.happen(ctx);

  const result = await ctx.sow('run-1', 'peas');

  expect(result).toMatchObject({ kind: 'rejected', earlierShortID: shortID });
});

test.each([
  { ruling: 'allow', kind: 'done' },
  { ruling: 'deny', kind: 'denied' },
] as const)('it ends a rejected call $kind once a rule says $ruling', async (row) => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.reject();

  ctx.rule.kind = row.ruling;

  const result = await ctx.sow('run-1', 'peas');

  expect(result.kind).toBe(row.kind);
});

test('it asks again for a call whose question expired', async () => {
  const ctx = await setupTest();

  ctx.outside.expiresAtMs = ctx.clock.now() + 5000;

  await ctx.sow('run-1', 'peas');

  ctx.clock.advance(5000);

  await ctx.runDue();

  ctx.outside.expiresAtMs = null;

  const openBefore = await ctx.readOpenCount();
  const result = await ctx.sow('run-1', 'peas');

  expect({ openBefore, kind: result.kind }).toStrictEqual({ openBefore: 0, kind: 'asked' });
});

test('it asks again for a call whose question was withdrawn', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.withdraw();

  const openBefore = await ctx.readOpenCount();
  const result = await ctx.sow('run-1', 'peas');

  expect({ openBefore, kind: result.kind }).toStrictEqual({ openBefore: 0, kind: 'asked' });
});

test('it asks again for a call whose question the user put off', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');
  await ctx.putOff(ctx.clock.now() + 600_000);

  const result = await ctx.sow('run-1', 'peas');

  expect(result.kind).toBe('asked');
});

test('it rejects a repeat that a rule asks about only once its prepare has run', async () => {
  const ctx = await setupTest();

  await ctx.sow('run-1', 'peas');

  const shortID = await ctx.reject();

  // The first look allows the call, and the rule changes while it prepares.
  ctx.rule.kind = 'allow';

  ctx.outside.prepare = () => {
    ctx.rule.kind = 'ask';

    return Promise.resolve();
  };

  const result = await ctx.sow('run-1', 'peas');

  expect({ result, sown: ctx.outside.sown }).toStrictEqual({
    result: expect.objectContaining({ kind: 'rejected', earlierShortID: shortID }),
    sown: [],
  });
});

test('it asks about a call when the user rejected only an attempt to send it', async () => {
  const ctx = await setupTest();

  ctx.rule.kind = 'allow';
  ctx.rule.ofAttempts = 'ask';

  await ctx.water('run-1', 'peas');

  await waitFor(async () => {
    const openCount = await ctx.readOpenCount();

    expect(openCount).toBe(1);
  });

  await ctx.reject();

  ctx.rule.kind = 'ask';

  const result = await ctx.water('run-1', 'peas');

  expect(result.kind).toBe('asked');
});
