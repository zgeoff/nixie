import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { LogFields, ProbeResult, RetryRule } from '../../types.ts';

async function setupTest() {
  const requests: { key: string; text: string }[] = [];
  const replies: PromiseWithResolvers<number>[] = [];
  const lines: LogFields[] = [];

  // What runs once a post's action has committed, as an attempt or a probe begins, and inside the
  // write that records its outcome.
  const moments = {
    committed: () => {},
    attempting: () => {},
    probing: () => {},
    recording: () => {},
  };

  // The policy allows everything unless the test sets one of these. It then breaks before each
  // attempt, or asks before each new post.
  const policy = { isBroken: false, asksBeforeNew: false };

  // What the service says when nixie asks it whether it has a post.
  const service: { looked: ProbeResult<null> } = { looked: { kind: 'landed', sent: null } };

  // Each call defines the feature again, as a new process does. A rule given here takes the place of
  // the one each operation has.
  const buildPost = (changedRule?: RetryRule) => {
    const kit = defineFeature<object>()({
      name: 'post',
      subjects: { record: { shortIDPrefix: 'rec', forget: 'plain' } },
      migrations: [],
    });

    const buildDeliver = (retry: RetryRule, probe?: () => Promise<ProbeResult<null>>) =>
      kit.operation({
        description: 'Posts a note to the test service.',
        input: z.object({ text: z.string() }),
        output: z.null(),
        impact: () => ({
          changesData: false,
          undoable: false,
          destinations: [{ kind: 'service', id: 'test-service' }],
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
        apply: (tx, input) => {
          tx.afterCommit(() => {
            moments.committed();
          });

          return tx.send({ text: input.text });
        },
        send: {
          intent: z.object({ text: z.string() }),
          retry,
          ...(probe === undefined ? {} : { probe }),
          attempt: async (intent, context) => {
            const reply = Promise.withResolvers<number>();

            requests.push({ key: context.key, text: intent.text });
            replies.push(reply);
            moments.attempting();

            context.signal.addEventListener('abort', () => {
              reply.reject(new Error('cut off'));
            });

            const status = await reply.promise;

            if (status !== 200) {
              throw new Error(`the service answered ${status}`);
            }

            return null;
          },
          record: async (tx, _intent, outcome) => {
            if (outcome.kind === 'done') {
              await tx.append({ kind: 'post.recorded', subject: tx.newSubject('post.record') });
            }

            moments.recording();
          },
        },
      });

    const records = kit.projection({
      name: 'records',
      version: 1,
      kinds: ['post.recorded'],
      reset: () => Promise.resolve(),
      apply: () => Promise.resolve(),
      forget: () => Promise.resolve(),
    });

    return kit.feature({
      projections: [records],
      operations: {
        'post.with-key': buildDeliver(changedRule ?? { kind: 'with-key', windowMs: 60_000 }),
        'post.repeatable': buildDeliver(changedRule ?? { kind: 'repeatable' }),
        'post.never-retried': buildDeliver(changedRule ?? { kind: 'never' }),

        'post.probed': buildDeliver(changedRule ?? { kind: 'never' }, () => {
          moments.probing();

          return Promise.resolve(service.looked);
        }),
      },
    });
  };

  const testHost = await startTestHost({
    features: [buildPost()],
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
    policy: (_wired, input) => {
      if (policy.isBroken && input.check.kind === 'attempt') {
        return Promise.reject(new Error('the rules table was busy'));
      }

      const asks =
        policy.asksBeforeNew && input.check.kind === 'new' && input.operation.startsWith('post.');

      return Promise.resolve({
        kind: asks ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },
      });
    },
  });

  const owner = testHost.capability();

  const readSend = (host: Pick<typeof testHost, 'store'> = testHost) =>
    host.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
    buildPost,
    lines,
    moments,
    policy,
    service,
    requests,
    owner,
    post: (text: string, waitForOutcomeMs: number) =>
      owner.act('post.with-key', { text }, { waitForOutcomeMs }),
    reply: (status: number) => {
      replies.shift()?.resolve(status);
    },

    // Crashes the host the first time it reaches the moment, and returns the host that starts next.
    crashAt: (moment: keyof typeof moments) => {
      const next = Promise.withResolvers<typeof testHost>();

      moments[moment] = () => {
        moments[moment] = () => {};

        next.resolve(testHost.crash([buildPost()]));
      };

      return next.promise;
    },
    readSend,

    // The database refuses every change to a send in this state, until the jam is cleared.
    jamSends: (state: 'attempting' | 'unknown') =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`
          create trigger jam_sends before update on kernel_sends when old.state = ${sql.lit(state)}
          begin select raise(abort, 'the letterbox is stuck'); end
        `.execute(KERNEL_OWNER.toTables(tx));
      }),
    clearJam: () =>
      testHost.store.withWriteTransaction(async (tx) => {
        await sql`drop trigger jam_sends`.execute(KERNEL_OWNER.toTables(tx));
      }),

    // Waits until the send's committed row holds these values.
    sendReaches: (values: Record<string, unknown>) =>
      waitFor(async () => {
        const send = await readSend();

        expect(send).toMatchObject(values);
      }),
    readOpenQuestions: (host: Pick<typeof testHost, 'store'> = testHost) =>
      host.store.withReadTransaction((tx) =>
        KERNEL_OWNER.toTables(tx)
          .selectFrom('kernel_questions')
          .select(['reason', 'send_id', 'state'])
          .where('state', '=', 'open')
          .execute(),
      ),
  };
}

test("it sends a committed send once to the service, under a key from its action's ID", async () => {
  const ctx = await setupTest();

  const acting = ctx.post('north', 5000);

  await waitForQuiet();

  ctx.reply(200);

  const result = await acting;
  const send = await ctx.readSend();

  expect({ result, state: send.state, requests: ctx.requests }).toStrictEqual({
    result: {
      kind: 'sent',
      actionID: expect.any(String),
      outcome: { kind: 'done', sent: null, confirmedBy: null },
      sources: [{ type: 'post.record', id: expect.any(String) }],
    },
    state: 'done',
    requests: [{ key: `${send.action_id}.0`, text: 'north' }],
  });
});

test('it asks the owner, and sends nothing, when a retry is claimed after the key window closed', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 0);

  await waitForQuiet();

  ctx.reply(500);

  await ctx.sendReaches({ state: 'queued', attempts: 1, next_attempt_at_ms: 30_000 });

  ctx.clock.advance(70_000);

  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  const send = await ctx.readSend();
  const questions = await ctx.readOpenQuestions();

  expect({ state: send.state, requests: ctx.requests.length, questions }).toStrictEqual({
    state: 'unknown',
    requests: 1,
    questions: [{ reason: 'unknown-send', send_id: send.send_id, state: 'open' }],
  });
});

test('it asks the owner at once when the retry delay would land past the key window', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 0);

  await waitForQuiet();

  ctx.clock.advance(40_000);
  ctx.reply(500);

  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  const send = await ctx.readSend();
  const questions = await ctx.readOpenQuestions();

  expect({
    nextAttemptAtMs: send.next_attempt_at_ms,
    requests: ctx.requests.length,
    questions,
  }).toStrictEqual({
    nextAttemptAtMs: null,
    requests: 1,
    questions: [{ reason: 'unknown-send', send_id: send.send_id, state: 'open' }],
  });
});

test('it asks the owner once the key window closes on a retry that waits for a broken policy', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 0);

  await waitForQuiet();

  ctx.policy.isBroken = true;

  ctx.reply(500);

  await ctx.sendReaches({ state: 'queued', attempts: 1, next_attempt_at_ms: 30_000 });

  await waitForQuiet();

  ctx.clock.advance(30_000);

  await waitForQuiet();

  const waiting = await ctx.readSend();

  ctx.clock.advance(30_000);

  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  expect({ waited: waiting.state, requests: ctx.requests.length }).toStrictEqual({
    waited: 'queued',
    requests: 1,
  });
});

test.each([
  {
    title: 'sends again under the same key, and records the answer once,',
    operation: 'post.repeatable',
    requests: 2,
    recorded: 1,
    atRestart: { kind: 'sending', sendID: expect.any(String), sources: [] },
    outcome: { kind: 'done', sent: null, confirmedBy: null },
    sources: [{ type: 'post.record', id: expect.any(String) }],
  },
  {
    title: 'sends once, and answers a repeat as unknown,',
    operation: 'post.never-retried',
    requests: 1,
    recorded: 0,
    atRestart: { kind: 'sent', outcome: { kind: 'unknown', attempts: 1 }, sources: [] },
    outcome: { kind: 'unknown', attempts: 1 },
    sources: [],
  },
  {
    title: 'sends once, and records the post that the service says it has,',
    operation: 'post.probed',
    requests: 1,
    recorded: 1,
    atRestart: { kind: 'sending', sendID: expect.any(String), sources: [] },
    outcome: { kind: 'done', sent: null, confirmedBy: 'probe' },
    sources: [{ type: 'post.record', id: expect.any(String) }],
  },
] as const)(
  'it $title when nixie crashes before it records the answer to $operation',
  async (row) => {
    const ctx = await setupTest();

    const crashed = ctx.crashAt('recording');

    await ctx.owner.act(row.operation, { text: 'north' }, { once: 'thread-1/call-1' });

    await waitForQuiet();

    ctx.reply(200);

    const second = await crashed;

    await waitForQuiet();

    const atRestart = await second
      .capability()
      .act(row.operation, { text: 'north' }, { once: 'thread-1/call-1' });

    // Past the retry delay, and past the time before nixie asks the service about a post.
    second.clock.advance(60_000);

    await waitForQuiet();

    ctx.reply(200);

    await waitForQuiet();

    const repeat = await second
      .capability()
      .act(row.operation, { text: 'north' }, { once: 'thread-1/call-1' });

    await waitForQuiet();

    const recorded = await second.readKindPayloads('post.recorded');

    invariant(repeat.kind === 'sent', `the repeat ended ${repeat.kind}`);

    expect({
      atRestart,
      repeat,
      recorded: recorded.length,
      requests: ctx.requests,
    }).toStrictEqual({
      atRestart: { ...row.atRestart, actionID: repeat.actionID },
      repeat: {
        kind: 'sent',
        actionID: repeat.actionID,
        outcome: { ...row.outcome },
        sources: [...row.sources],
      },
      recorded: row.recorded,
      requests: Array.from({ length: row.requests }, () => ({
        key: `${repeat.actionID}.0`,
        text: 'north',
      })),
    });
  },
);

test('it asks the owner, and sends nothing more, at the third unknown outcome in a row, counting one that a crash cut', async () => {
  const ctx = await setupTest();

  const crashed = ctx.crashAt('recording');

  await ctx.owner.act('post.repeatable', { text: 'north' });

  await waitForQuiet();

  ctx.reply(200);

  const second = await crashed;

  await waitForQuiet();

  second.clock.advance(30_000);

  await waitForQuiet();

  ctx.reply(500);

  await waitForQuiet();

  second.clock.advance(120_000);

  await waitForQuiet();

  ctx.reply(500);

  await waitForQuiet();

  second.clock.advance(3_600_000);

  await waitForQuiet();

  const listed = await second.capability().act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

  expect({
    questions: listed.value.map((question) => question.reason.kind),
    requests: ctx.requests.length,
  }).toStrictEqual({ questions: ['unknown-send'], requests: 3 });
});

type TestContext = Awaited<ReturnType<typeof setupTest>>;

type HostSeed = (ctx: TestContext) => Promise<Pick<TestContext, 'crash'>>;

test.each([
  {
    name: 'during the attempt',
    startLast: ((ctx) => Promise.resolve(ctx)) satisfies HostSeed,
  },
  {
    name: 'after a restart set when the post goes again',
    startLast: (async (ctx) => {
      const second = await ctx.crash([ctx.buildPost()]);

      await waitForQuiet();

      const send = await ctx.readSend(second);

      invariant(send.state === 'queued', `the restart left the send ${send.state}`);

      return second;
    }) satisfies HostSeed,
  },
])(
  'it asks the owner, and sends nothing more, when nixie crashes $name and starts past the key window',
  async (row) => {
    const ctx = await setupTest();

    await ctx.owner.act('post.with-key', { text: 'north' }, { once: 'thread-1/call-1' });

    await waitForQuiet();

    const last = await row.startLast(ctx);

    const starting = last.crash([ctx.buildPost()]);

    // Before the next host first reads the clock, as time passes while nixie is down.
    ctx.clock.advance(70_000);

    const next = await starting;

    await waitForQuiet();

    const you = next.capability();

    const repeat = await you.act('post.with-key', { text: 'north' }, { once: 'thread-1/call-1' });
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(repeat.kind === 'sent', `the repeat ended ${repeat.kind}`);
    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    expect({
      repeat,
      questions: listed.value.map((question) => question.reason.kind),
      requests: ctx.requests,
    }).toStrictEqual({
      repeat: {
        kind: 'sent',
        actionID: repeat.actionID,
        outcome: { kind: 'unknown', attempts: 1 },
        sources: [],
      },
      questions: ['unknown-send'],
      requests: [{ key: `${repeat.actionID}.0`, text: 'north' }],
    });
  },
);

type PostSeed = (ctx: TestContext) => Promise<unknown>;

test.each([
  {
    name: 'a rule allowed',
    begin: ((ctx) =>
      ctx.owner.act(
        'post.never-retried',
        { text: 'north' },
        { once: 'thread-1/call-1' },
      )) satisfies PostSeed,
    questions: [],
  },
  {
    name: 'you approved',
    begin: (async (ctx) => {
      ctx.policy.asksBeforeNew = true;

      await ctx.owner.act('post.never-retried', { text: 'north' }, { once: 'thread-1/call-1' });

      const listed = await ctx.owner.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'the post asked a readable question');

      return ctx.owner.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    }) satisfies PostSeed,
    questions: ['answered'],
  },
])(
  'it sends once a post that $name, and a repeat sends and asks nothing more, when nixie crashes after the action commits and before the claim',
  async (row) => {
    const ctx = await setupTest();

    const crashed = ctx.crashAt('committed');

    void row.begin(ctx);

    const second = await crashed;

    await waitForQuiet();

    ctx.reply(200);

    await waitForQuiet();

    const you = second.capability();

    const repeat = await you.act(
      'post.never-retried',
      { text: 'north' },
      { once: 'thread-1/call-1' },
    );

    await waitForQuiet();

    const listed = await you.act('kernel.questions', {});

    invariant(repeat.kind === 'sent', `the repeat ended ${repeat.kind}`);
    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    expect({
      repeat,
      requests: ctx.requests,
      questions: listed.value.map((question) => question.state.kind),
    }).toStrictEqual({
      repeat: {
        kind: 'sent',
        actionID: repeat.actionID,
        outcome: { kind: 'done', sent: null, confirmedBy: null },
        sources: [{ type: 'post.record', id: expect.any(String) }],
      },
      requests: [{ key: `${repeat.actionID}.0`, text: 'north' }],
      questions: [...row.questions],
    });
  },
);

test.each([
  {
    title: 'asks the owner, and sends nothing more,',
    operation: 'post.never-retried',
    requests: 1,
    outcome: { kind: 'unknown', attempts: 1 },
  },
  {
    title: 'sends again',
    operation: 'post.repeatable',
    requests: 2,
    outcome: { kind: 'done', sent: null, confirmedBy: null },
  },
] as const)(
  'it $title with no restart once the store takes writes again, when it could not record the end of $operation',
  async (row) => {
    const ctx = await setupTest();

    const acting = ctx.owner.act(row.operation, { text: 'north' }, { waitForOutcomeMs: 600_000 });

    await waitForQuiet();

    await ctx.jamSends('attempting');

    ctx.reply(200);

    await waitForQuiet();

    await ctx.clearJam();

    // Past the wait after work that failed, then past the delay before a send goes again.
    ctx.clock.advance(30_000);

    await waitForQuiet();

    ctx.clock.advance(30_000);

    await waitForQuiet();

    ctx.reply(200);

    const result = await acting;

    expect({
      outcome: result.kind === 'sent' ? result.outcome : result,
      requests: ctx.requests.length,
    }).toStrictEqual({ outcome: row.outcome, requests: row.requests });
  },
);

test.each([
  { name: 'an attempt was cut', operation: 'post.never-retried', askedAfterMs: 0 },
  {
    name: 'the service could not say whether it has the post',
    operation: 'post.probed',
    askedAfterMs: 60_000,
  },
] as const)(
  'it asks the owner at once about a send queued as never to repeat when $name, though its operation may now repeat',
  async (row) => {
    const ctx = await setupTest();

    ctx.service.looked = { kind: 'unknown' };

    await ctx.owner.act(row.operation, { text: 'north' });

    await waitForQuiet();

    const second = await ctx.crash([ctx.buildPost({ kind: 'repeatable' })]);

    second.clock.advance(row.askedAfterMs);

    await waitForQuiet();

    // Before the delay after which a send that may repeat goes again.
    const questions = await ctx.readOpenQuestions(second);

    second.clock.advance(30_000);

    await waitForQuiet();

    expect({
      questions: questions.map((question) => question.reason),
      requests: ctx.requests.length,
    }).toStrictEqual({ questions: ['unknown-send'], requests: 1 });
  },
);

test.each([
  {
    name: 'an operation that could repeat no longer may',
    operation: 'post.repeatable',
    changedRule: { kind: 'never' },
    claimedAtMs: 30_000,
  },
  {
    name: 'the key window it was queued with closes, though its operation has a longer one,',
    operation: 'post.with-key',
    changedRule: { kind: 'with-key', windowMs: 600_000 },
    claimedAtMs: 70_000,
  },
] as const)(
  'it asks the owner, and sends nothing more, when $name as its send waits to go again',
  async (row) => {
    const ctx = await setupTest();

    await ctx.owner.act(row.operation, { text: 'north' });

    await waitForQuiet();

    ctx.reply(500);

    await ctx.sendReaches({ state: 'queued', attempts: 1, next_attempt_at_ms: 30_000 });

    const second = await ctx.crash([ctx.buildPost(row.changedRule)]);

    second.clock.advance(row.claimedAtMs);

    await waitForQuiet();

    const questions = await ctx.readOpenQuestions(second);

    expect({
      questions: questions.map((question) => question.reason),
      requests: ctx.requests.length,
    }).toStrictEqual({ questions: ['unknown-send'], requests: 1 });
  },
);

test.each([
  {
    title:
      'asks the owner, and sends nothing more, when the service could not say whether it has a post',
    looked: { kind: 'unknown' },
    questions: ['unknown-send'],
    requests: 1,
  },
  {
    title: 'sends a post again that the service said it never got',
    looked: { kind: 'missing' },
    questions: [],
    requests: 2,
  },
] as const)(
  'it $title, though its operation may no longer repeat as the post waits to go again',
  async (row) => {
    const ctx = await setupTest();

    ctx.service.looked = row.looked;

    // Queued under a rule that allows a repeat, by a start that has one.
    const first = await ctx.crash([ctx.buildPost({ kind: 'repeatable' })]);

    await first.capability().act('post.probed', { text: 'north' });

    await waitForQuiet();

    ctx.reply(500);

    await waitForQuiet();

    ctx.policy.isBroken = true;

    // Past the time before nixie asks the service about a post.
    first.clock.advance(60_000);

    await waitForQuiet();

    const waiting = await ctx.readSend(first);

    ctx.policy.isBroken = false;

    const second = await first.crash([ctx.buildPost({ kind: 'never' })]);

    second.clock.advance(1_800_000);

    await waitForQuiet();

    const questions = await ctx.readOpenQuestions(second);

    expect({
      waiting: waiting.state,
      questions: questions.map((question) => question.reason),
      requests: ctx.requests.length,
    }).toStrictEqual({ waiting: 'queued', questions: [...row.questions], requests: row.requests });
  },
);

test.each([
  { name: 'an attempt', operation: 'post.never-retried', moment: 'attempting', silentMs: 0 },
  {
    name: 'the record of an answer',
    operation: 'post.never-retried',
    moment: 'recording',
    silentMs: 0,
  },
  { name: 'a probe', operation: 'post.probed', moment: 'probing', silentMs: 60_000 },
  {
    name: 'the record of a post that a probe found',
    operation: 'post.probed',
    moment: 'recording',
    silentMs: 60_000,
  },
] as const)(
  "it writes one line with the action and the error's class, and none of its words, when $name breaks",
  async (row) => {
    const ctx = await setupTest();

    ctx.moments[row.moment] = () => {
      throw new TypeError('no stamp for the letter to north');
    };

    const result = await ctx.owner.act(row.operation, { text: 'north' });

    await waitForQuiet();

    // Past the time limit of an attempt that gets no answer.
    ctx.clock.advance(row.silentMs);

    await waitForQuiet();

    ctx.reply(200);

    await waitForQuiet();

    // Past the time an attempt gets to wind up, then past the time before a probe.
    ctx.clock.advance(5000);

    await waitForQuiet();

    ctx.clock.advance(60_000);

    await waitForQuiet();

    invariant(result.kind === 'sending', `the post ended ${result.kind}`);

    expect(ctx.lines).toStrictEqual([
      {
        event: 'kernel.worker_failed',
        worker: 'kernel.sends',
        actionID: result.actionID,
        operation: row.operation,
        error: 'TypeError',
      },
    ]);
  },
);

test('it writes no line when a service stays silent past the time limit', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('post.never-retried', { text: 'north' });

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  ctx.clock.advance(5000);

  await ctx.sendReaches({ state: 'unknown', attempts: 1 });

  expect(ctx.lines).toStrictEqual([]);
});

test('it writes no line for an attempt that a stop of nixie cuts off', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('post.never-retried', { text: 'north' });

  await waitForQuiet();

  const restarting = ctx.restart([ctx.buildPost()]);

  // Past the time that a stop gives an attempt.
  await waitForQuiet();

  ctx.clock.advance(30_000);

  await restarting;

  expect(ctx.lines).toStrictEqual([]);
});

test('it writes one line for a send while the store refuses to keep what became of it', async () => {
  const ctx = await setupTest();

  ctx.moments.probing = () => {
    throw new TypeError('no stamp for the letter to north');
  };

  await ctx.owner.act('post.probed', { text: 'north' });

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  ctx.clock.advance(5000);

  await ctx.sendReaches({ state: 'unknown', attempts: 1 });
  await ctx.jamSends('unknown');

  ctx.clock.advance(60_000);

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.lines).toStrictEqual([
    {
      event: 'kernel.worker_failed',
      worker: 'kernel.sends',
      actionID: expect.any(String),
      operation: 'post.probed',
      error: 'TypeError',
    },
    {
      event: 'kernel.worker_failed',
      worker: 'kernel.sends',
      error: expect.any(String),
      code: expect.any(String),
    },
  ]);
});
