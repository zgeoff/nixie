import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { z } from 'zod';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';

async function setupTest() {
  const requests: { key: string | null; text: string }[] = [];
  const replies: PromiseWithResolvers<Response>[] = [];
  const arrivals: { count: number; resolve: () => void }[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const json: unknown = await request.json();

    const body = z.object({ text: z.string() }).parse(json);
    const reply = Promise.withResolvers<Response>();

    requests.push({ key: request.headers.get('idempotency-key'), text: body.text });
    replies.push(reply);

    for (const arrival of arrivals.filter((waiting) => requests.length >= waiting.count)) {
      arrival.resolve();
    }

    return reply.promise;
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });
  const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

  const deliver = kit.operation({
    description: 'Posts a note to the test service.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-service' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Post ${input.text}.`, fields: [] }),
    apply: (tx, input) => tx.send({ text: input.text }),
    send: {
      intent: z.object({ text: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: async (intent, context) => {
        const response = await fetch(new URL('/notes', server.url), {
          method: 'POST',
          headers: { 'idempotency-key': context.key },
          body: JSON.stringify(intent),
          signal: context.signal,
        });

        if (!response.ok) {
          throw new Error(`the service answered ${response.status}`);
        }

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  const post = kit.feature({ operations: { 'post.deliver': deliver } });

  // Whether the policy breaks now before each attempt. It allows everything else.
  const policy = { isBroken: false };

  const testHost = await startTestHost({
    features: [post],
    policy: (_wired, input) =>
      policy.isBroken && input.check.kind === 'attempt'
        ? Promise.reject(new Error('the rules table was busy'))
        : Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  });

  // After the host's own stop, so the host aborts its attempts before the service goes.
  onTestFinished(async () => {
    await server.stop(true);
  });

  const owner = testHost.capability();

  const readSend = () =>
    testHost.store.withReadTransaction((tx) =>
      KERNEL_OWNER.toTables(tx).selectFrom('kernel_sends').selectAll().executeTakeFirstOrThrow(),
    );

  return {
    ...testHost,
    policy,
    requests,
    post: (text: string, waitForOutcomeMs: number) =>
      owner.act('post.deliver', { text }, { waitForOutcomeMs }),
    reply: (status: number) => {
      replies.shift()?.resolve(new Response(null, { status }));
    },
    requestArrived: (count: number) => {
      const arrived = Promise.withResolvers<undefined>();

      arrivals.push({
        count,
        resolve: () => {
          arrived.resolve(undefined);
        },
      });

      if (requests.length >= count) {
        arrived.resolve(undefined);
      }

      return arrived.promise;
    },
    readSend,

    // Waits until the send's committed row holds these values.
    sendReaches: (values: Record<string, unknown>) =>
      waitFor(async () => {
        const send = await readSend();

        expect(send).toMatchObject(values);
      }),
    readOpenQuestions: () =>
      testHost.store.withReadTransaction((tx) =>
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

  await ctx.requestArrived(1);

  ctx.reply(200);

  const result = await acting;
  const send = await ctx.readSend();

  expect({ result, state: send.state, requests: ctx.requests }).toStrictEqual({
    result: {
      kind: 'sent',
      actionID: expect.any(String),
      outcome: { kind: 'done', sent: null, confirmedBy: null },
      sources: [],
    },
    state: 'done',
    requests: [{ key: `${send.action_id}.0`, text: 'north' }],
  });
});

test('it asks the owner, and sends nothing, when a retry is claimed after the key window closed', async () => {
  const ctx = await setupTest();

  await ctx.post('north', 0);
  await ctx.requestArrived(1);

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
  await ctx.requestArrived(1);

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
  await ctx.requestArrived(1);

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
