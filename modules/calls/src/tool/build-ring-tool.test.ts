import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { writeDoNotDisturb } from '../do-not-disturb/write-do-not-disturb';
import { startCall } from '../start/start-call';
import type { TestCallsOptions } from '../test-utils';
import { startTestCalls } from '../test-utils';
import { buildRingTool } from './build-ring-tool';

async function setupTest(options: TestCallsOptions = {}) {
  const ctx = await startTestCalls(options);

  return {
    ...ctx,
    ring: (reason: string, thread: string) =>
      buildRingTool(() => ctx.context, 3).run(
        buildMockToolCall({ tool: 'call.ring', input: { reason } }),
        buildMockToolContext({ run: { thread } }),
      ),
  };
}

test('it answers with the call ID while the call rings, and records the ring on the thread that rang', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.ring('The frost warning moved up.', 'task-garden');
  const rang = await readRecords(ctx.log, { afterSequence: 0, kinds: ['call.rang'] });

  expect({ outcome, threads: rang.map((entry) => entry.record.thread) }).toStrictEqual({
    outcome: { status: 'ok', result: { callID: expect.any(String), ringing: true } },
    threads: ['task-garden'],
  });
});

test('it answers a refused ring with its refusal', async () => {
  const ctx = await setupTest();

  await writeDoNotDisturb(ctx.context, true);

  const outcome = await ctx.ring('The frost warning moved up.', 'conversation');

  expect(outcome).toStrictEqual({ status: 'ok', result: { refused: 'do_not_disturb' } });
});

test('it answers a ring that no call can start as a tool error with the reason', async () => {
  const ctx = await setupTest({ pricePerMinuteMicros: null });
  const outcome = await ctx.ring('The frost warning moved up.', 'conversation');

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'Calls cannot start until voice/voice.yaml sets price_per_minute. Send a message instead.',
  });
});

test('it answers a ring while a call runs as call_running', async () => {
  const ctx = await setupTest();

  await startCall(ctx.context, { carryingSession: 'identity-1' });

  const outcome = await ctx.ring('The frost warning moved up.', 'conversation');

  expect(outcome).toStrictEqual({ status: 'ok', result: { refused: 'call_running' } });
});

test('it answers with a tool error when calls are off', async () => {
  const outcome = await buildRingTool(() => {}, 3).run(
    buildMockToolCall({ tool: 'call.ring', input: { reason: 'A parcel.' } }),
    buildMockToolContext({ run: { thread: 'conversation' } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'Calls are off. Send a message instead.',
  });
});

test('it names the most rings in an hour that it was built with', () => {
  const tool = buildRingTool(() => {}, 5);

  expect(tool.description).toInclude('can ring at most 5 times an hour');
});
