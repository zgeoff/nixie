import { expect, test } from 'bun:test';
import type { BudgetsContext } from '@heynixie/budgets';
import { buildBuiltInBudgets, readBudgetLedger } from '@heynixie/budgets';
import { nixieSchema } from '@heynixie/db/migration';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import invariant from 'tiny-invariant';
import { buildToolRegistry } from '../build-tool-registry';
import type { ToolCallOptions } from '../call-record/tool-call-options';
import { findToolDeclaration } from '../policy-call/find-tool-declaration';
import { runToolCall } from '../run-tool-call';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { buildMockVariantToolDefinition } from '../test-utils/build-mock-variant-tool-definition';
import { buildStubActionQueue } from '../test-utils/build-stub-action-queue';
import { setupTestLog } from '../test-utils/setup-test-log';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import type { JsonToolDefinition, PaidTool, ToolContext, ToolOutcome, ToolRun } from '../types';
import { ToolResultRefusedError } from '../types';
import { runApprovedCall } from './run-approved-call';

interface ApprovalOverrides {
  readonly input?: JSONObject;
  readonly tool?: string;
}

// A direct tool that asks, so its call is stored and waits for the owner.
async function setupTest(outcome?: ToolOutcome, paid?: PaidTool, toolName = 'notes_wipe') {
  // the name that the registry gives the tool, which a migration moves after the call
  const names = { current: toolName };
  const pin = { current: 'pin-a' };

  // the definitions snapshot in force, and the one that supplied the tool's declaration
  const snapshot = { current: 'sha256:test', declaredBy: 'sha256:test' };

  // runs while the tool prepares, as a seed that lands while the approved call waits does
  const prepared: { onPrepare: (() => void) | null } = { onPrepare: null };

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'task-1',
    tools: [toolName],
    model: { model: 'model-a', profile: 'chat-direct' },
    stepRunID: 'task-1@1',
  };

  const actionHash = buildActionHash({
    tool: toolName,
    input: { query: 'old' },
    destinations: [],
    deadlineAt: null,
  });

  const testLog = await setupTestLog();

  const contexts: ToolContext[] = [];

  const tool: JsonToolDefinition = buildMockJsonToolDefinition({
    name: toolName,
    ...(paid === undefined ? {} : { paid }),
    declaration: { effects: ['export'], results: { text: 'untrusted' } },
    prepare: () => {
      prepared.onPrepare?.();

      return Promise.resolve({ destinations: [] });
    },
    run: (_call, context) => {
      contexts.push(context);

      return Promise.resolve(outcome ?? { status: 'ok', result: { text: 'wiped' } });
    },
  });

  // a tool whose pin can move is read from a source, as a proxied tool is
  const registry = buildToolRegistry([], testToolTextValues, [
    {
      toolNames: () => [names.current],
      findTool: (name) =>
        buildToolRegistry(
          [
            {
              ...tool,
              name: names.current,
              pinHash: pin.current,
              definitionsHash: snapshot.declaredBy,
            },
          ],
          testToolTextValues,
        ).findTool(name),
    },
  ]);

  const budgets: BudgetsContext = {
    log: testLog.log,
    clock: testLog.log.writer.clock,
    zone: 'UTC',
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    builtIn: () => buildBuiltInBudgets([toolName]),
  };

  const options: ToolCallOptions = {
    registry,
    decide: readStarterDecisionPoint((name) => findToolDeclaration(registry, name)),
    log: testLog.log,
    definitions: () => ({ snapshotHash: snapshot.current }),
    queue: buildStubActionQueue().queue,
    queuedWaitMs: 10_000,
    budgets,
  };

  await runToolCall(
    { tool: toolName, input: { query: 'old' }, toolUseID: 'toolu_1' },
    run,
    options,
  );

  return {
    pin,
    snapshot,
    prepared,
    options,
    budgets,
    log: testLog.log,
    contexts,
    readRecords: async () => {
      const entries = await readRecords(testLog.log, { afterSequence: 0 });

      return entries.map((entry) => entry.record);
    },
    run,
    moveTool: async (current: string) => {
      const migration = nixieSchema.migrations.find(
        (candidate) => candidate.name === 'store tool names in one style',
      );

      invariant(migration);

      names.current = current;

      await withWriteTransaction(testLog.log.writer, (tx) => migration.up(tx));
    },
    approve: (overrides: ApprovalOverrides) =>
      runApprovedCall(
        {
          actionID: 'proposal-1',
          tool: overrides.tool ?? names.current,
          input: overrides.input ?? { query: 'old' },
          callSequence: 1,
          actionHash,
        },
        { ...run, tools: [names.current] },
        options,
      ),
  };
}

test('it runs the approved call once, with the step run, the sequence of the stored call and the approval', async () => {
  const ctx = await setupTest();

  await ctx.approve({});

  expect(ctx.contexts).toStrictEqual([{ run: ctx.run, callSequence: 1, isApproved: true }]);
});

test('it runs the approved call of a tool that a migration renamed after the call, under the hash the call was made with', async () => {
  const ctx = await setupTest(undefined, undefined, 'tasks.list');

  await ctx.moveTool('task.list');

  const approved = await ctx.approve({});

  expect(approved).toMatchObject({ status: 'done', result: { text: 'wiped' } });
});

test('it writes the result as the call answers under the approval, naming the action', async () => {
  const ctx = await setupTest();
  const approved = await ctx.approve({});
  const records = await ctx.readRecords();

  const [called] = records;
  const result = records.at(4);

  expect(approved).toStrictEqual({
    status: 'done',
    resultSequence: 5,
    result: { text: 'wiped' },
    images: [],
  });

  expect(result).toMatchObject({
    kind: 'tool_result',
    parent: 1,
    thread: 'task-1',
    contentSource: 'untrusted',
    payload: {
      outcome: 'result',
      actionID: 'proposal-1',
      sources: { text: 'untrusted' },
    },
    erasable: { status: 'readable', fields: { result: { text: 'wiped' } } },
  });

  expect(result?.payload['callID']).toBe(called?.payload['callID']);
});

test('it returns the result of an approved call with no related item, which a forget before the render could leave stale', async () => {
  const ctx = await setupTest({
    status: 'ok',
    result: {
      text: 'wiped',
      related: [{ shortID: 'k3m9q2xzab', text: 'The tomatoes live in the greenhouse' }],
    },
  });

  const approved = await ctx.approve({});

  expect(approved).toStrictEqual({
    status: 'done',
    resultSequence: 5,
    result: { text: 'wiped' },
    images: [],
  });
});

test('it fails the call of a tool that errored, and writes the error as the result', async () => {
  const ctx = await setupTest({ status: 'error', message: 'the file service said no' });
  const approved = await ctx.approve({});
  const records = await ctx.readRecords();

  expect(approved).toStrictEqual({ status: 'failed', resultSequence: 5 });

  expect(records[4]).toMatchObject({
    contentSource: 'untrusted',
    payload: { outcome: 'error', actionID: 'proposal-1' },
    erasable: { status: 'readable', fields: { message: 'the file service said no' } },
  });
});

test('it reports an approved call whose result is past the ceiling done, because the tool ran', async () => {
  const ctx = await setupTest({ status: 'ok', result: { text: 'a'.repeat(200_000) } });
  const approved = await ctx.approve({});

  expect(approved).toMatchObject({
    status: 'done',
    result: { note: expect.stringContaining('Do not run it again') },
  });
});

test('it reports the call refused, with its code and result, when the tool marks a refusal', async () => {
  const ctx = await setupTest({
    status: 'ok',
    result: { text: 'nothing to wipe' },
    refusalCode: 'NOTHING_FOUND',
  });

  const approved = await ctx.approve({});

  expect(approved).toStrictEqual({
    status: 'refused',
    resultSequence: 5,
    code: 'NOTHING_FOUND',
    result: { text: 'nothing to wipe' },
    images: [],
  });
});

test('it runs nothing when the arguments differ from the approved call', async () => {
  const ctx = await setupTest();
  const approved = await ctx.approve({ input: { query: 'new' } });
  const records = await ctx.readRecords();

  expect(approved).toStrictEqual({ status: 'changed' });
  expect(ctx.contexts).toStrictEqual([]);

  expect(records.map((record) => record.kind)).toStrictEqual([
    'tool_called',
    'proposals.proposed',
    'policy.action_proposed',
    'tool_result',
  ]);
});

test('it runs nothing for a tool the registry does not hold', async () => {
  const ctx = await setupTest();
  const approved = await ctx.approve({ tool: 'notes_gone' });

  expect(approved).toStrictEqual({ status: 'unavailable' });
  expect(ctx.contexts).toStrictEqual([]);
});

test("it marks the result of an approved variant call with the sources of that variant's own declaration", async () => {
  const testLog = await setupTestLog();

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'task-1',
    tools: ['jobs_start'],
    model: { model: 'model-a', profile: 'chat-direct' },
    stepRunID: 'task-1@1',
  };

  const tool = buildMockVariantToolDefinition({
    declaration: { effects: ['export'], results: { text: 'owner_data' } },
    variants: {
      pick: () => 'risky',
      declarations: {
        risky: {
          effects: ['export'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
      },
    },
    run: () => Promise.resolve({ status: 'ok', result: { text: 'a page said hello' } }),
  });

  const registry = buildToolRegistry([tool], testToolTextValues);

  const options: ToolCallOptions = {
    registry,
    decide: readStarterDecisionPoint((name) => findToolDeclaration(registry, name)),
    log: testLog.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    queue: buildStubActionQueue().queue,
    queuedWaitMs: 10_000,
  };

  const input = { kind: 'risky', query: 'hello' };

  await runToolCall({ tool: 'jobs_start', input, toolUseID: 'toolu_1' }, run, options);

  const approved = await runApprovedCall(
    {
      actionID: 'proposal-1',
      tool: 'jobs_start',
      input,
      callSequence: 1,
      actionHash: buildActionHash({
        tool: 'jobs_start',
        input,
        destinations: [],
        deadlineAt: null,
      }),
    },
    run,
    options,
  );

  const entries = await readRecords(testLog.log, { afterSequence: 0 });

  const result = entries.map((entry) => entry.record).at(-1);

  expect(approved).toMatchObject({ status: 'done' });

  expect(result).toMatchObject({
    kind: 'tool_result',
    contentSource: 'untrusted',
    payload: { actionID: 'proposal-1', sources: { text: 'untrusted' } },
  });
});

test('it charges the approved call of a paid tool once, in the transaction of its result record', async () => {
  const ctx = await setupTest(undefined, { priceMicros: 40_000 });

  await ctx.approve({});

  const day = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'notes_wipe-day');

  expect(day).toMatchObject({ spentMicros: 40_000 });
});

test('it writes the charge of an approved call after its result record, which commit together', async () => {
  const ctx = await setupTest(undefined, { priceMicros: 40_000 });

  await ctx.approve({});

  const records = await ctx.readRecords();

  expect(records.slice(-3).map((record) => record.kind)).toStrictEqual([
    'tool_result',
    'budget.charged',
    'budget.charged',
  ]);
});

test('it charges nothing for an approved call that failed with no bill', async () => {
  const ctx = await setupTest(
    { status: 'error', message: 'the provider said no' },
    { priceMicros: 40_000 },
  );

  await ctx.approve({});

  const day = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'notes_wipe-day');

  expect(day).toMatchObject({ spentMicros: 0 });
});

test('it keeps the charge of an approved call whose provider billed before the error', async () => {
  const ctx = await setupTest(
    { status: 'error', message: 'the provider failed late', billed: true },
    { priceMicros: 40_000 },
  );

  await ctx.approve({});

  const day = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'notes_wipe-day');

  expect(day).toMatchObject({ spentMicros: 40_000 });
});

test('it keeps the charge of an approved call whose result the log refuses', async () => {
  const ctx = await setupTest(
    {
      status: 'ok',
      result: { text: 'wiped' },
      writeBeside: () => Promise.reject(new ToolResultRefusedError('the write was refused')),
    },
    { priceMicros: 40_000 },
  );

  const approved = await ctx.approve({});
  const day = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'notes_wipe-day');

  expect([approved, day?.spentMicros]).toStrictEqual([
    { status: 'failed', resultSequence: 5 },
    40_000,
  ]);
});

test('it refuses the approved call of a paid tool whose budget is full, and runs nothing', async () => {
  const ctx = await setupTest(undefined, { priceMicros: 6_000_000 });
  const approved = await ctx.approve({});

  expect(approved).toStrictEqual({ status: 'failed', resultSequence: 5 });
  expect(ctx.contexts).toStrictEqual([]);
});

test('it fails an approved call whose tool reported its own failure, and never counts it done', async () => {
  const ctx = await setupTest({
    status: 'ok',
    result: { text: 'no such item' },
    isError: true,
  });

  const approved = await ctx.approve({});

  expect(approved).toStrictEqual({ status: 'failed', resultSequence: 5 });
});

test('it runs nothing for an approved call whose tool changed its pin after the call', async () => {
  const ctx = await setupTest();

  ctx.pin.current = 'pin-b';

  const approved = await ctx.approve({});

  expect([approved, ctx.contexts]).toStrictEqual([{ status: 'changed' }, []]);
});

test('it runs nothing for an approved call whose declaration moved to another snapshot while the call was preparing', async () => {
  const ctx = await setupTest();

  ctx.prepared.onPrepare = () => {
    ctx.snapshot.current = 'sha256:seeded';
    ctx.snapshot.declaredBy = 'sha256:seeded';
  };

  const approved = await ctx.approve({});

  expect([approved, ctx.contexts]).toStrictEqual([{ status: 'changed' }, []]);
});
