import { expect, onTestFinished, test } from 'bun:test';
import { publishChanged, readRecords, writeRecords } from '@heynixie/log/records';
import { buildExpiryErasable, expiryErasableDescriptor, runExpiry } from '@heynixie/memory';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildMockToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { verifySessionToken } from '../session/verify-session-token';
import { buildSeeder } from '../test-utils/build-seeder';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';
import { readHeadSequence } from '../utils/read-head-sequence';
import { streamLivePage } from './stream-live-page';

async function setupTest() {
  const api = await startTestAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');
  const caller = await verifySessionToken(api.context, laptop.token);

  invariant(caller !== null, 'a fresh session verifies');

  return {
    ...api,
    laptop,
    seed: buildSeeder(api),
    runExpiredToolCall: async () => {
      const dayMs = 86_400_000;

      const lookup = buildMockToolDefinition({
        name: 'notes.lookup',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'The locker code is 2291.' } }),
      });

      await runToolCall(
        { tool: 'notes.lookup', input: { query: 'locker' }, toolUseID: null },
        {
          runID: 'run-1',
          thread: 'conversation',
          tools: ['notes.lookup'],
          model: { model: 'test-model', profile: 'standard' },
        },
        {
          registry: buildToolRegistry([lookup], testToolTextValues),
          decide: buildAllowingDecisionPoint(),
          log: api.context.log,
          definitions: () => ({ snapshotHash: 'sha256:test' }),
          queue: {
            enqueue: () => Promise.reject(new Error('the lookup runs direct')),
            readRepeat: () => Promise.resolve(null),
            readOpenRepeat: () => Promise.resolve(null),
            readOpenAsk: () => Promise.resolve(null),
            waitForOutcome: () => Promise.resolve(null),
          },
          queuedWaitMs: 1000,
        },
      );

      const expiry = api.runner.register({
        ...expiryErasableDescriptor,
        ...buildExpiryErasable({ log: api.context.log }),
      });

      await runExpiry(expiry, {
        nowMs: Date.now() + 400 * dayMs,
        expireAfterMs: 365 * dayMs,
        batchSize: 500,
      });
    },
    follow: (
      head: number,
      thread: string | undefined,
      afterSequence: number,
      signal?: AbortSignal,
    ) =>
      streamLivePage(api.context, caller, {
        head,
        afterSequence,
        lastEventID: undefined,
        thread,
        clipPayloads: undefined,
        signal,
        buildUnauthorized: () => new Error('the session is revoked'),
      }),
  };
}

test('it attaches each proposal to its own record when replaying one thread', async () => {
  const ctx = await setupTest();
  const before = await readHeadSequence(ctx.context);

  const [first, , last] = await writeRecords(
    ctx.context.log,
    [
      { thread: 'conversation', proposalID: 'first', shortID: 'a3f7k5n2pq' },
      { thread: 'garden', proposalID: 'other', shortID: 'g3f7k5n2pq' },
      { thread: 'conversation', proposalID: 'last', shortID: 'z3f7k5n2pq' },
    ].map((proposal) => ({
      kind: 'proposals.proposed' as const,
      definitions: { snapshotHash: 'sha256:test' },
      thread: proposal.thread,
      payload: {
        ...proposal,
        family: 'action',
        kind: 'action',
        riskClass: 'routine',
        actionHash: 'sha256:test',
        ruleHash: null,
        cause: 'no_rule',
        taskID: null,
        lapsesAt: 100_000,
        deadlineAt: null,
        replaces: null,
      },
    })),
  );

  invariant(first && last);

  const seen = [];

  for await (const event of ctx.follow(last.sequence, 'conversation', before)) {
    if (event.kind === 'record') {
      seen.push(event.record);

      if (event.record.sequence === last.sequence) {
        break;
      }
    }
  }

  expect(seen).toStrictEqual([
    {
      kind: 'proposals.proposed',
      sequence: first.sequence,
      recordedAt: first.recordedAt,
      thread: 'conversation',
      proposal: { proposalID: 'first', shortID: 'a3f7k5n2pq' },
    },
    {
      kind: 'proposals.proposed',
      sequence: last.sequence,
      recordedAt: last.recordedAt,
      thread: 'conversation',
      proposal: { proposalID: 'last', shortID: 'z3f7k5n2pq' },
    },
  ]);
});

test('it sends a topic between the records of a replay that fills its batches', async () => {
  const ctx = await setupTest();

  await writeRecords(
    ctx.context.log,
    Array.from({ length: 250 }, (_unused, index) => ({
      kind: 'tool_called' as const,
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        callID: `call-${index}`,
        runID: 'conversation',
        toolUseID: null,
        tool: 'web.fetch',
        model: 'test-model',
        profile: 'test',
      },
    })),
  );

  const head = await readHeadSequence(ctx.context);

  const events = ctx.follow(head, 'conversation', 0);

  await events.next();

  publishChanged(ctx.writer, ['nixie']);

  const seen: string[] = [];

  for await (const event of events) {
    seen.push(event.kind);

    if (event.kind === 'changed') {
      break;
    }
  }

  expect(seen.filter((kind) => kind === 'record').length).toBeLessThan(100);
});

test('it tells a thread on screen at the start of an expiry which of its records the expiry removes', async () => {
  const ctx = await setupTest();

  await ctx.runExpiredToolCall();

  const head = await readHeadSequence(ctx.context);

  const [result] = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['tool_result'],
    limit: 1,
  });

  invariant(result, 'the call wrote a result');

  const notices: unknown[] = [];

  for await (const event of ctx.follow(head, 'conversation', 0)) {
    if (event.kind === 'record' && event.record.expiry !== undefined) {
      notices.push(event.record.expiry);
      break;
    }
  }

  expect(notices).toStrictEqual([{ sequences: [result.record.sequence] }]);
});

test('it sends a saved reply that arrives while a thread on screen waits', async () => {
  const ctx = await setupTest();
  const step = await ctx.seed.conversationStep();
  const head = await readHeadSequence(ctx.context);

  const stop = new AbortController();

  onTestFinished(() => {
    stop.abort();
  });

  const events = ctx.follow(head, 'conversation', head, stop.signal);

  const opened = await events.next();

  invariant(opened.done !== true && opened.value.kind === 'opened', 'the stream opened first');
  publishChanged(ctx.writer, ['nixie']);

  const seen: unknown[] = [];

  ignoreRejection(
    (async () => {
      for await (const event of events) {
        // a record event is a proxy that carries its event ID, which a strict match refuses
        seen.push({ ...event });
      }
    })(),
    'a failed stream leaves the test without the events it waits for',
  );

  await waitFor(() => {
    invariant(seen.length === 1, 'the first read came back empty, and the stream waits');
  });

  const reply = await ctx.seed.keptReply({
    claim: step.claim,
    thread: 'conversation',
    text: 'The beans go in the east bed.',
  });

  await waitFor(() => {
    expect(seen).toStrictEqual([
      { kind: 'changed', topics: ['nixie'] },
      {
        kind: 'record',
        record: {
          kind: 'model.request_started',
          recordedAt: expect.any(Date),
          sequence: expect.any(Number),
          thread: 'conversation',
        },
      },
      {
        kind: 'record',
        record: {
          kind: 'model.message',
          recordedAt: expect.any(Date),
          sequence: expect.any(Number),
          thread: 'conversation',
        },
      },
      {
        kind: 'record',
        record: {
          kind: 'model.reply',
          message: { text: 'The beans go in the east bed.' },
          recordedAt: reply.recordedAt,
          sequence: reply.sequence,
          thread: 'conversation',
        },
      },
    ]);
  });
});

test('it tells a thread on screen at the finish of an expiry, for a view that read its records after the start', async () => {
  const ctx = await setupTest();

  await ctx.runExpiredToolCall();

  const head = await readHeadSequence(ctx.context);

  const [started] = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['erasure.started'],
    limit: 1,
  });

  const [result] = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['tool_result'],
    limit: 1,
  });

  invariant(started && result, 'the expiry wrote its start and the call a result');

  const notices: unknown[] = [];

  for await (const event of ctx.follow(head, 'conversation', started.record.sequence)) {
    if (event.kind === 'record' && event.record.expiry !== undefined) {
      notices.push(event.record.expiry);
      break;
    }
  }

  expect(notices).toStrictEqual([{ sequences: [result.record.sequence] }]);
});
