import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { Policy, PolicyInput } from '../../types.ts';
import { buildTestTower } from '../test-utils/build-test-tower.ts';
import type { Belfry } from '../test-utils/build-test-tower.ts';
import type { SendState } from '../types.ts';

async function setupTest() {
  const rung: string[] = [];

  const belfry: Belfry = {
    isBellUp: true,
    basis: 'v1',
    ring: (tune) => {
      rung.push(tune);

      return Promise.resolve('dong');
    },
  };

  // What the policy says before each attempt of a send. It allows everything else.
  const rules: { rule: (input: PolicyInput) => ReturnType<Policy> } = {
    rule: () => Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  };

  const tower = buildTestTower(belfry);

  const testHost = await startTestHost({
    features: [tower],
    policy: (_wired, input) =>
      input.check.kind === 'attempt'
        ? rules.rule(input)
        : Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  });

  const readSend = () =>
    testHost.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
    belfry,
    rung,
    rules,
    tower,
    readSend,
    ring: async (tune: string) => {
      const sending = await testHost
        .capability(undefined, { cause: [{ type: 'tower.visit', id: 'visit-1' }] })
        .actByName('bell.ring', { tune });

      invariant(sending.kind === 'sending', `the ring ended ${sending.kind}`);

      return sending.actionID;
    },

    // The rulings given before an attempt, leaving out those the action got as it began.
    readAttemptRulings: () =>
      testHost.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_rulings')
          .select(['ruling'])
          .where('check', '=', 'attempt')
          .execute(),
      ),
    sendReaches: (state: SendState) =>
      waitFor(async () => {
        const send = await readSend();

        expect(send.state).toBe(state);
      }),
    waitForRetry: () =>
      waitFor(async () => {
        const send = await readSend();

        expect(send).toMatchObject({ state: 'queued', attempts: 1 });
      }),
    readQuestions: async () => {
      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      return listed.value;
    },
  };
}

test('it ends a waiting send whose operation has gone as failed, saying nothing was sent', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () =>
    Promise.reject(
      new SendRefusedError('the bell is busy', { changed: 'nothing', canClear: true }),
    );

  const actionID = await ctx.ring('evensong');

  await ctx.waitForRetry();

  ctx.belfry.isBellUp = false;

  ctx.clock.advance(3_600_000);

  await ctx.runWorker('kernel.due');

  const payloads = await ctx.readActionPayloads(actionID);

  expect(payloads.settled).toMatchObject({
    kind: 'present',
    payload: {
      result: {
        kind: 'sent',
        outcome: { kind: 'failed', reason: 'bell.ring has gone, so nothing was sent' },
      },
    },
  });
});

test('it asks the user, and offers no send again, when a send that may have gone out waits and its operation has gone', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () => Promise.reject(new Error('the rope snapped'));

  await ctx.ring('evensong');
  await ctx.waitForRetry();

  ctx.belfry.isBellUp = false;

  ctx.clock.advance(3_600_000);

  await ctx.runWorker('kernel.due');

  const questions = await ctx.readQuestions();

  expect(
    questions.map((question) => ({
      reason: question.reason.kind,
      description: question.description,
      choices: question.choices.map((choice) => choice.label),
    })),
  ).toStrictEqual([
    {
      reason: 'unknown-send',
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Ring the evensong tune.',
          fields: [{ label: 'Tune', value: 'evensong' }],
        },
        version: expect.stringMatching(/^kept\//u),
      },
      choices: ['It happened', 'Drop it'],
    },
  ]);
});

test('it leaves a send queued, with no ruling and no attempt, when nixie stops while the rules are read', async () => {
  const ctx = await setupTest();

  const reading = Promise.withResolvers<undefined>();

  ctx.rules.rule = () => {
    reading.resolve(undefined);

    return new Promise(() => {});
  };

  await ctx.ring('evensong');

  await reading.promise;

  await ctx.host.stop({ graceMs: 0 });

  const send = await ctx.readSend();

  expect({
    state: send.state,
    attempts: send.attempts,
    rulings: await ctx.readAttemptRulings(),
  }).toStrictEqual({ state: 'queued', attempts: 0, rulings: [] });
});

test('it leaves a send queued when nixie crashes while the rules are read, and sends it once after the restart', async () => {
  const ctx = await setupTest();

  const next = Promise.withResolvers<Awaited<ReturnType<typeof ctx.crash>>>();
  const allow = ctx.rules.rule;

  ctx.rules.rule = () => {
    ctx.rules.rule = allow;

    next.resolve(ctx.crash([buildTestTower(ctx.belfry)]));

    return new Promise(() => {});
  };

  await ctx.ring('evensong');

  const second = await next.promise;

  await waitFor(() => {
    expect(ctx.rung).toStrictEqual(['evensong']);
  });

  second.clock.advance(3_600_000);

  await waitForQuiet();

  const page = await second.capability().act('kernel.activity', {});

  invariant(page.kind === 'done', 'the activity reads');

  expect({
    rung: ctx.rung,
    sends: page.value.records.flatMap((record) => record.sends.map((send) => send.outcome)),
  }).toStrictEqual({ rung: ['evensong'], sends: ['done'] });
});

test.each([
  ['throws', () => Promise.reject(new Error('the rules table was busy'))],
  ['takes too long', () => new Promise<never>(() => {})],
  ['gives no ruling', () => Promise.resolve(JSON.parse('{"kind":"perhaps"}'))],
] satisfies [string, () => ReturnType<Policy>][])(
  'it sends once, with one ruling and one attempt, after a policy that %s recovers',
  async (_name, answerBadly) => {
    const ctx = await setupTest();

    const allow = ctx.rules.rule;
    const asked: number[] = [];

    ctx.rules.rule = (input) => {
      asked.push(input.atMs);

      ctx.rules.rule = allow;

      return answerBadly();
    };

    await ctx.ring('evensong');

    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });

    // Past the policy's own time limit, then past the first wait.
    ctx.clock.advance(6000);

    await waitForQuiet();

    ctx.clock.advance(30_000);

    await ctx.sendReaches('done');

    const send = await ctx.readSend();

    expect({
      attempts: send.attempts,
      rulings: await ctx.readAttemptRulings(),
      rung: ctx.rung,
    }).toStrictEqual({ attempts: 1, rulings: [{ ruling: 'allow' }], rung: ['evensong'] });
  },
);

test('it sends once after an impact that threw recovers', async () => {
  const ctx = await setupTest();

  const weighed: string[] = [];

  // The first two weigh the action as it begins, and the third weighs it before the attempt.
  ctx.belfry.weigh = () => {
    weighed.push('weighed');

    if (weighed.length === 3) {
      throw new Error('the scales jammed');
    }
  };

  await ctx.ring('evensong');

  await waitFor(() => {
    expect(weighed).toHaveLength(3);
  });

  await waitForQuiet();

  ctx.clock.advance(30_000);

  await ctx.sendReaches('done');

  expect(ctx.rung).toStrictEqual(['evensong']);
});

test('it asks a policy that keeps failing again after 30 seconds, 2, 8 and 30 minutes, then every 30 minutes', async () => {
  const ctx = await setupTest();

  const asked: number[] = [];

  ctx.rules.rule = (input) => {
    asked.push(input.atMs);

    return Promise.reject(new Error('the rules table was busy'));
  };

  await ctx.ring('evensong');

  await waitForQuiet();

  // Stops a moment before each wait ends, so a wait that ends early shows its own time.
  for (const waitMs of [30_000, 120_000, 480_000, 1_800_000, 1_800_000, 1_800_000]) {
    ctx.clock.advance(waitMs - 1);

    await waitForQuiet();

    ctx.clock.advance(1);

    await waitForQuiet();
  }

  const send = await ctx.readSend();

  expect({
    asked,
    state: send.state,
    attempts: send.attempts,
    rulings: await ctx.readAttemptRulings(),
  }).toStrictEqual({
    asked: [0, 30_000, 150_000, 630_000, 2_430_000, 4_230_000, 6_030_000],
    state: 'queued',
    attempts: 0,
    rulings: [],
  });
});

test('it ends a send that a rule denies before its first attempt, and says nothing of an attempt that may have gone', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = () =>
    Promise.resolve({ kind: 'deny', reason: { text: 'no bells at night', credits: [] } });

  await ctx.ring('evensong');
  await ctx.sendReaches('abandoned');
  await ctx.runWorker('kernel.due');

  expect({
    results: ctx.notices.map((notice) => notice.result),
    rulings: await ctx.readAttemptRulings(),
    rung: ctx.rung,
  }).toStrictEqual({
    results: [
      {
        kind: 'sent',
        actionID: expect.any(String),
        outcome: { kind: 'abandoned', by: 'ruling' },
        sources: [],
      },
    ],
    rulings: [{ ruling: 'deny' }],
    rung: [],
  });
});

test('it says that a send may have gone when a rule denies it after a lost attempt', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () => Promise.reject(new Error('the rope snapped'));

  await ctx.ring('evensong');
  await ctx.waitForRetry();

  ctx.rules.rule = () =>
    Promise.resolve({ kind: 'deny', reason: { text: 'no bells at night', credits: [] } });

  await waitForQuiet();

  ctx.clock.advance(30_000);

  await ctx.sendReaches('abandoned');

  ctx.clock.advance(5000);

  await ctx.runWorker('kernel.due');

  expect(ctx.notices.at(-1)?.result).toMatchObject({
    outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
  });
});

test('it ends a send that waits on a failing policy, and lists it as failing no more, once its task is stopped', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = () => Promise.reject(new Error('the rules table was busy'));

  await ctx.ring('evensong');

  await waitForQuiet();

  // The status lists a send from its second failed check in a row.
  ctx.clock.advance(30_000);

  await waitForQuiet();

  await ctx.write(ctx.tower, (tx) => tx.stopCause({ type: 'tower.visit', id: 'visit-1' }));

  const send = await ctx.readSend();

  expect({
    state: send.state,
    rulings: await ctx.readAttemptRulings(),
    status: await ctx.capability().act('kernel.status', {}),
  }).toStrictEqual({
    state: 'abandoned',
    rulings: [],
    status: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    },
  });
});

test('it ends a send that waits on a failing policy once its action is forgotten', async () => {
  const ctx = await setupTest();

  ctx.rules.rule = () => Promise.reject(new Error('the rules table was busy'));

  const actionID = await ctx.ring('evensong');

  await waitForQuiet();

  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  const send = await ctx.readSend();

  expect({ state: send.state, rulings: await ctx.readAttemptRulings() }).toStrictEqual({
    state: 'abandoned',
    rulings: [],
  });
});

test('it ends a send whose stored input no longer parses as failed when nothing was sent', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () =>
    Promise.reject(
      new SendRefusedError('the bell is busy', { changed: 'nothing', canClear: true }),
    );

  const actionID = await ctx.ring('evensong');

  await ctx.waitForRetry();

  await waitForQuiet();

  ctx.belfry.onlyTune = 'matins';

  ctx.clock.advance(30_000);

  await ctx.sendReaches('failed');

  const payloads = await ctx.readActionPayloads(actionID);

  expect(payloads.settled).toMatchObject({
    payload: {
      result: {
        kind: 'sent',
        outcome: {
          kind: 'failed',
          reason: 'the stored input no longer parses, so nothing was sent',
        },
      },
    },
  });
});

test('it asks the user about a send whose stored input no longer parses when an attempt may have gone', async () => {
  const ctx = await setupTest();

  ctx.belfry.ring = () => Promise.reject(new Error('the rope snapped'));

  await ctx.ring('evensong');
  await ctx.waitForRetry();

  await waitForQuiet();

  ctx.belfry.onlyTune = 'matins';

  ctx.clock.advance(30_000);

  await ctx.sendReaches('unknown');

  const questions = await ctx.readQuestions();

  expect(
    questions.map((question) => ({
      reason: question.reason.kind,
      choices: question.choices.map((choice) => choice.label),
    })),
  ).toStrictEqual([{ reason: 'unknown-send', choices: ['It happened', 'Drop it'] }]);
});
