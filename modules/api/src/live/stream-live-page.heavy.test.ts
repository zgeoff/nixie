import { expect, test } from 'bun:test';
import { publishChanged, readRecords, writeRecords } from '@heynixie/log/records';
import { buildExpiryErasable, expiryErasableDescriptor, runExpiry } from '@heynixie/memory';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { seedKeptReply } from '@heynixie/sessions/test-utils';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildMockToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { verifySessionToken } from '../session/verify-session-token';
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
    seedDeps: { log: api.context.log, definitions: () => ({ snapshotHash: 'sha256:test' }) },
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
          logThread: 'conversation',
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
    follow: (head: number, thread: string | undefined, afterSequence: number) =>
      streamLivePage(api.context, caller, {
        head,
        afterSequence,
        lastEventID: undefined,
        thread,
        clipPayloads: undefined,
        signal: undefined,
        buildUnauthorized: () => new Error('the session is revoked'),
      }),
  };
}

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

test('it sends a kept reply that arrives on a thread on screen marked as kept', async () => {
  const ctx = await setupTest();
  const head = await readHeadSequence(ctx.context);

  const events = ctx.follow(head, 'conversation', head);

  const opened = await events.next();

  invariant(!opened.done && opened.value.kind === 'opened', 'the stream opened first');

  const reply = await seedKeptReply(ctx.seedDeps, {
    thread: 'conversation',
    text: 'The beans go in the east bed.',
  });

  const records: unknown[] = [];

  for await (const event of events) {
    if (event.kind === 'record') {
      records.push(event.record);
      break;
    }
  }

  expect(records).toStrictEqual([
    {
      kind: 'model.reply',
      message: { isKept: true, text: 'The beans go in the east bed.' },
      recordedAt: reply.recordedAt,
      sequence: reply.sequence,
      thread: 'conversation',
    },
  ]);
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
