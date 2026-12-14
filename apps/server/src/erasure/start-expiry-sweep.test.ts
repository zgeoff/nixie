import { expect, onTestFinished, test } from 'bun:test';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildMockToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createTestClient, sendClientMessage, startInProcessNixie } from '../test-utils';
import { startExpirySweep } from './start-expiry-sweep';

function setupTest() {
  return {
    startSweepMemory: async () => {
      const dayMs = 86_400_000;
      const hourMs = 3_600_000;
      const clock = createFakeClock({ startMs: Date.UTC(2026, 0, 1) });

      const memory = await startTestMemory({ logClock: clock });

      const lookup = buildMockToolDefinition({ name: 'notes.lookup' });
      const logged: string[] = [];

      return {
        dayMs,
        hourMs,
        clock,
        memory,
        logged,
        callLookup: () =>
          runToolCall(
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
              log: memory.log,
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
          ),
        startSweep: (expireAfterMs: number) =>
          startExpirySweep(
            {
              context: { clock },
              config: { erasure: { expireAfterMs } },
              log: (event) => {
                logged.push(event);
              },
              cleanup: {
                defer: (cleanup) => {
                  onTestFinished(cleanup);

                  return Promise.resolve();
                },
              },
            },
            { expire: memory.expiry },
          ),
        readStatuses: async () => {
          const records = await readRecords(memory.log, {
            afterSequence: 0,
            kinds: ['tool_result'],
            limit: 10,
          });

          return records.map((read) => read.record.erasable.status);
        },
      };
    },

    startNixieRun: async () => {
      const nixie = await startInProcessNixie({
        hasStarterRules: false,
        isLoopToolSearch: true,
        isGoogleOff: true,
        isDevicesOff: true,
        isMcpOff: true,
        isComputerOff: true,
        isCodeOff: true,
        beforeStart: async (files) => {
          const definitions = join(dirname(files.configPath), 'definitions');

          await writeFile(join(definitions, 'nixie.yaml'), 'format: 3\n');
          await mkdir(join(definitions, 'rules'));

          await writeFile(
            join(definitions, 'rules', 'start.yaml'),
            'allow-tools:\n  outcome: allow\n  tools: [forget.message, tool.search]\n',
          );
        },
      });

      await nixie.waitForLogEvent('ready');

      const api = await createTestClient(nixie);

      nixie.guest.addKindReplies('conversation', { text: 'Noted.' });

      const sent = await sendClientMessage(
        api.client,
        { text: 'The shed key is under the pot.' },
        'Noted.',
      );

      const reply = sent.find((record) => record.kind === 'model.reply');

      invariant(reply, 'the first reply is in the thread');

      nixie.guest.addKindReplies(
        'conversation',
        { toolUse: { name: 'mcp__nixie__tool_search', input: { query: 'forget message' } } },
        {
          toolUse: {
            name: 'mcp__nixie__forget_message',
            input: { record: String(reply.sequence) },
          },
        },
        { text: 'Removed it.' },
      );

      await sendClientMessage(api.client, { text: 'Forget your previous reply.' }, 'Removed it.');

      return { nixie };
    },
  };
}

test('it sleeps an hour between passes', async () => {
  const base = setupTest();

  const ctx = await base.startSweepMemory();

  await ctx.startSweep(365 * ctx.dayMs);

  await waitForCondition(() => ctx.clock.delays.length > 0);

  expect(ctx.clock.delays).toStrictEqual([ctx.hourMs]);
});

test('it expires a payload that outgrows the configured age at a later hourly pass, not at the first', async () => {
  const base = setupTest();

  const ctx = await base.startSweepMemory();

  await ctx.callLookup();

  ctx.clock.advance(29 * ctx.dayMs);

  await ctx.startSweep(30 * ctx.dayMs);

  await waitForCondition(() => ctx.clock.delays.length === 1);

  const atStart = await ctx.readStatuses();

  ctx.clock.advance(2 * ctx.dayMs);

  await waitForCondition(() => ctx.logged.includes('expiry.finished'));

  const atEnd = await ctx.readStatuses();

  expect(atStart).toStrictEqual(['readable']);
  expect(atEnd).toStrictEqual(['shredded']);
  expect(ctx.logged).toContain('expiry.finished');
});

test('it leaves a payload alone while the configured age has not passed', async () => {
  const base = setupTest();

  const ctx = await base.startSweepMemory();

  await ctx.callLookup();

  ctx.clock.advance(29 * ctx.dayMs);

  await ctx.startSweep(365 * ctx.dayMs);

  await waitForCondition(() => ctx.clock.delays.length === 1);

  ctx.clock.advance(ctx.hourMs);

  await waitForCondition(() => ctx.clock.delays.length === 2);

  const statuses = await ctx.readStatuses();

  expect(statuses).toStrictEqual(['readable']);
  expect(ctx.logged).toStrictEqual([]);
});

test('it expires the tool result and the connector result of a past run at the next start, and leaves the owner message', async () => {
  const base = setupTest();

  const ctx = await base.startNixieRun();

  ctx.nixie.signalStop();

  const first = await ctx.nixie.waitForExit();

  // Expiring the transcript during the first run would discard the tools the search loaded.
  await appendFile(ctx.nixie.configPath, '\nerasure:\n  expire_after_days: 0.00000001\n');

  const again = ctx.nixie.startAgain();

  await again.waitForLogEvent('expiry.finished');

  again.signalStop();

  const second = await again.waitForExit();

  const isForgetOutcome = (record: (typeof first.records)[number]) =>
    record.kind === 'action.outcome' && record.payload['tool'] === 'forget.message';

  const expirable = first.records.filter(
    (record) =>
      (record.kind === 'tool_result' || isForgetOutcome(record)) &&
      record.erasable.status === 'readable',
  );

  const owner = first.records.filter((record) => record.kind === 'owner_message');

  const statusOf = (sequence: number) =>
    second.records.find((record) => record.sequence === sequence)?.erasable.status;

  expect(
    first.records
      .filter(isForgetOutcome)
      .map((record) => [record.payload['status'], record.erasable.status]),
  ).toStrictEqual([['done', 'readable']]);

  expect(new Set(expirable.map((record) => record.kind))).toStrictEqual(
    new Set(['tool_result', 'action.outcome']),
  );

  expect(expirable.map((record) => statusOf(record.sequence))).toSatisfyAll(
    (status) => status === 'shredded',
  );

  expect(owner.map((record) => statusOf(record.sequence))).toSatisfyAll(
    (status) => status === 'readable',
  );
});
