import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { mapActionProposalRecord } from '@heynixie/policy/action';
import type { RuleEntry } from '@heynixie/policy/rules';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildProposalsProjection } from '@heynixie/proposals';
import invariant from 'tiny-invariant';
import { buildToolRegistry } from '../build-tool-registry';
import { findToolDeclaration } from '../policy-call/find-tool-declaration';
import { runToolCall } from '../run-tool-call';
import { toResultMessage } from '../settle/to-result-message';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { buildStubActionQueue } from '../test-utils/build-stub-action-queue';
import { setupTestLog } from '../test-utils/setup-test-log';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import type { ToolRun } from '../types';
import { settleOpenCall } from './settle-open-call';
import type { ToolCallOptions } from './tool-call-options';
import type { WrittenResult } from './types';

async function setupTest(
  tools: readonly ReturnType<typeof buildMockJsonToolDefinition>[],
  extraRules: readonly RuleEntry[] = [],
) {
  const testLog = await setupTestLog();

  const log = {
    ...testLog.log,
    projections: [...testLog.log.projections, buildProposalsProjection([mapActionProposalRecord])],
  };

  const registry = buildToolRegistry(tools, testToolTextValues, []);
  const queue = buildStubActionQueue();
  const runs: { tool: string }[] = [];

  const options: ToolCallOptions = {
    registry,
    decide: readStarterDecisionPoint((tool) => findToolDeclaration(registry, tool), { extraRules }),
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    queue: queue.queue,
    queuedWaitMs: 0,
    requireStepHeld: () => Promise.resolve(),
  };

  const run: ToolRun = {
    runID: 'task-1',
    thread: 'task-1',
    tools: tools.map((tool) => tool.name),
    model: { model: 'model-a', profile: 'chat-direct' },
    stepRunID: 'task-1:2@1',
    turnStepKeys: ['task-1:1', 'task-1:2'],
  };

  const written: WrittenResult[] = [];

  return {
    log,
    queue,
    runs,
    written,

    // The result's transaction fails after the call record commits, as a kill there leaves it.
    callUntilResult: async (tool: string) => {
      await Promise.allSettled([
        runToolCall({ tool, input: { query: 'old' }, toolUseID: null, callKey: '14:0' }, run, {
          ...options,
          writeBesideResult: () => Promise.reject(new Error('the host died')),
        }),
      ]);

      const [called] = await readRecords(log, { afterSequence: 0, kinds: ['tool_called'] });

      invariant(called, 'the call record committed');

      return called.record;
    },
    settle: (called: LogRecord) =>
      settleOpenCall(called, run, {
        ...options,
        writeBesideResult: (_tx, _callKey, result) => {
          written.push(result);

          return Promise.resolve();
        },
      }),
    readResultTexts: async () => {
      const entries = await readRecords(log, { afterSequence: 0, kinds: ['tool_result'] });

      return entries.map((entry) => entry.record.erasable);
    },
  };
}

test('it stores the status of the action that the queue holds for the call', async () => {
  const ctx = await setupTest([
    buildMockJsonToolDefinition({
      name: 'test.send',
      execution: 'queued',
      declaration: { effects: ['send'] },
    }),
  ]);

  const called = await ctx.callUntilResult('test.send');

  const actionID = ctx.queue.actions[0]?.actionID;

  await ctx.settle(called);

  const results = await ctx.readResultTexts();

  expect(results).toStrictEqual([
    { status: 'readable', fields: { message: `queued as ${String(actionID)}` } },
  ]);
});

test('it recovers a finished action and its picture after a result field was removed', async () => {
  const ctx = await setupTest([
    buildMockJsonToolDefinition({
      name: 'test.send',
      execution: 'queued',
      declaration: { effects: ['send'] },
    }),
  ]);

  const called = await ctx.callUntilResult('test.send');

  const [action] = ctx.queue.actions;

  invariant(action, 'the call queued an action');

  const picture = { mediaType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) };

  ctx.queue.writeOutcome(action.actionID, {
    outcome: 'done',
    result: { text: 'Saved the layout.', isShown: true },
    images: [picture],
  });

  await ctx.settle(called);

  expect(ctx.queue.actions).toHaveLength(1);

  expect(ctx.written[0]?.settled.reply).toStrictEqual({
    kind: 'typed',
    result: { text: 'Saved the layout.' },
    images: [picture],
  });
});

test('it stores the ask that names the open proposal of the call', async () => {
  const ctx = await setupTest([
    buildMockJsonToolDefinition({
      name: 'files_delete',
      execution: 'queued',
      declaration: { effects: ['delete'] },
    }),
  ]);

  const called = await ctx.callUntilResult('files_delete');

  await ctx.settle(called);

  const results = await ctx.readResultTexts();

  expect(results).toStrictEqual([
    {
      status: 'readable',
      fields: {
        message: expect.stringMatching(/^Waiting for approval as `[^`]+`\./u),
      },
    },
  ]);
});

test('it restores the condition notice from the decision when recovering a pending proposal', async () => {
  const ctx = await setupTest(
    [
      buildMockJsonToolDefinition({
        name: 'test.send',
        execution: 'queued',
        declaration: { effects: ['send'] },
      }),
    ],
    [
      {
        id: 'check-batch',
        revision: 1,
        rule: {
          id: 'check-batch',
          outcome: 'ask',
          effects: ['send'],
          cel: 'args.count > 5',
          note: 'Ask about large batches.',
        },
      },
    ],
  );

  const called = await ctx.callUntilResult('test.send');

  await ctx.settle(called);

  const inputs = ctx.written.map(
    (result) => toResultMessage(result.settled, 0, () => 'abcd').message.content,
  );

  expect(inputs).toStrictEqual([
    [
      { type: 'text', text: expect.stringMatching(/^Waiting for approval as /u) },
      {
        type: 'text',
        text: 'The condition of the rule `check-batch` failed with the error no_such_key.',
      },
    ],
  ]);
});

test('it stores an unknown outcome for a direct call that has no action and no proposal', async () => {
  const ctx = await setupTest([buildMockJsonToolDefinition({ name: 'notes_read' })]);
  const called = await ctx.callUntilResult('notes_read');

  await ctx.settle(called);

  const results = await ctx.readResultTexts();

  expect(results).toStrictEqual([
    {
      status: 'readable',
      fields: {
        message:
          'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
      },
    },
  ]);
});

test('it writes the input record beside the result it stores', async () => {
  const ctx = await setupTest([buildMockJsonToolDefinition({ name: 'notes_read' })]);
  const called = await ctx.callUntilResult('notes_read');

  await ctx.settle(called);

  const results = await readRecords(ctx.log, { afterSequence: 0, kinds: ['tool_result'] });

  expect(ctx.written.map((result) => result.sequence)).toStrictEqual(
    results.map((entry) => entry.record.sequence),
  );
});

test('it recovers the pending coding start with the short proposal ID', async () => {
  const ctx = await setupTest([
    buildMockJsonToolDefinition({
      name: 'coding.start',
      declaration: { effects: ['coding_start'], destinations: ['query'] },
    }),
  ]);

  const called = await ctx.callUntilResult('coding.start');

  await ctx.settle(called);

  const results = await ctx.readResultTexts();

  expect(results).toStrictEqual([
    {
      status: 'readable',
      fields: { state: 'awaiting_approval', proposalID: expect.stringMatching(/^[a-z0-9]{10}$/u) },
    },
  ]);
});
