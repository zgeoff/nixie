import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { CheckPromptProposal, PromptsTables } from '../types';
import { buildPromptEditTool } from './build-prompt-edit-tool';
import { buildPromptOverrideHash } from './build-prompt-override-hash';
import { buildPromptVersion } from './build-prompt-version';
import { readPendingPromptProposals } from './read-pending-prompt-proposals';
import { readPromptApproval } from './read-prompt-approval';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-prompt-edit-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    readSource: () =>
      Promise.resolve({
        approvalID: null,
        hash: null,
        pullRequest: null,
        override: undefined,
        persona: undefined,
      }),
    log: { writer, deploymentKey, projections: [] },
  };
}

test("it records no proposal when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  });

  const outcome = await tool
    .run(
      buildMockToolCall({
        callID: 'call-1',
        tool: 'prompt.edit',
        input: {
          id: 'compaction',
          version: buildPromptVersion('compaction', undefined),
          part: 'safety',
          body: 'Answer with the summary alone.\n',
          reason: 'The summaries ramble past the word target.',
        },
      }),
      buildMockToolContext({
        run: {
          runID: 'run-1',
          requireUncut: () =>
            Promise.reject(new Error('a forget finished after the step claimed the task')),
        },
      }),
    )
    .catch((error: unknown) => error);

  const records = await readRecords(ctx.log, { afterSequence: 0 });

  expect({ outcome, records }).toStrictEqual({ outcome: expect.any(Error), records: [] });
});

test("it records the override on the caller's thread, queues its export at once, and asks nobody", async () => {
  const ctx = await setupTest();

  const wakeExports = mock(() => {});

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
    wakeExports,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['prompts.override_proposed', 'prompts.override_approved'],
  });

  const approvals = await ctx.log.writer.db
    .$extendTables<PromptsTables>()
    .selectFrom('prompt_approvals')
    .select(['prompt_id', 'state', 'thread'])
    .execute();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      status: 'submitted',
      message: expect.stringContaining('nixie opens a pull request on the definitions repo'),
    },
  });

  expect(wakeExports).toHaveBeenCalledTimes(1);

  expect(approvals).toStrictEqual([
    { prompt_id: 'compaction', state: 'current', thread: 'conversation' },
  ]);

  expect(records.map((entry) => [entry.record.kind, entry.record.thread])).toStrictEqual([
    ['prompts.override_proposed', 'conversation'],
    ['prompts.override_approved', 'conversation'],
  ]);

  expect(records.map((entry) => entry.record)).toMatchObject([
    {
      payload: {
        promptID: 'compaction',
        proposalHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
        baseHash: null,
        entry: { safety: 'prompts/compaction/safety.md' },
        reason: 'The summaries ramble past the word target.',
        provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
      },
    },
    { payload: { approver: 'rule', isEdited: false } },
  ]);
});

test('it leaves no pending proposal for an override that the rules allowed', async () => {
  const ctx = await setupTest();

  const context = {
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  };

  await buildPromptEditTool(context).run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const pending = await readPendingPromptProposals(context);

  expect(pending).toStrictEqual([]);
});

test('it keeps the reason of an override that the rules allowed for its export', async () => {
  const ctx = await setupTest();

  await buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  }).run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const [row] = await ctx.log.writer.db
    .$extendTables<PromptsTables>()
    .selectFrom('prompt_approvals')
    .select('approval_id')
    .execute();

  const approval = await readPromptApproval(ctx.log.writer.db, row?.approval_id ?? '');

  expect(approval.reason).toBe('The summaries ramble past the word target.');
});

test('it records the owner as the approver of a call that the owner approved', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  });

  await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    { ...buildMockToolContext({ run: { runID: 'run-1' } }), isApproved: true },
  );

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['prompts.override_approved'],
  });

  expect(records.map((entry) => entry.record)).toMatchObject([{ payload: { approver: 'owner' } }]);
});

test('it records the hash of the override in force as the base of the override', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: () => {
      const override = { parts: { safety: 'Answer in one line.' }, template: null };

      return Promise.resolve({
        approvalID: null,
        hash: buildPromptOverrideHash(override),
        override,
        persona: undefined,
        pullRequest: null,
      });
    },
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: { compaction: { parts: { safety: 'Answer in one line.' }, template: null } },
    }),
    checkProposal: () => [],
  });

  await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', {
          parts: { safety: 'Answer in one line.' },
          template: null,
        }),
        part: 'safety',
        body: 'Answer with the summary alone.\n',
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['prompts.override_proposed'],
  });

  expect(records.map((entry) => entry.record.payload['baseHash'])).toStrictEqual([
    expect.stringMatching(/^[0-9a-f]{64}$/u),
  ]);
});

test('it passes the entry and the files to the definitions check, and refuses with every problem', async () => {
  const ctx = await setupTest();

  const checkProposal = mock<CheckPromptProposal>(() => [
    { path: 'nixie.yaml', reason: 'prompts.compaction: the prompt has no part tone' },
    {
      path: 'prompts/compaction/safety.md',
      reason: 'no part of prompts.compaction reads the file',
    },
  ]);

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'safety',
        body: 'Be warm.\n',
        reason: 'Warmer summaries.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['prompts.override_proposed'],
  });

  expect(checkProposal).toHaveBeenCalledExactlyOnceWith({
    id: 'compaction',
    entry: { safety: 'prompts/compaction/safety.md' },
    files: [{ path: 'prompts/compaction/safety.md', text: 'Be warm.\n' }],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'the override fails the definitions checks: nixie.yaml: prompts.compaction: the prompt has no part tone; prompts/compaction/safety.md: no part of prompts.compaction reads the file',
  });

  expect(records).toStrictEqual([]);
});

test('it refuses an override with no reason', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: {},
    }),
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: '_template',
        body: '{{ parts.safety }}',
        reason: '  ',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'an override needs a reason, in a sentence',
  });
});

test('it refuses an override before any definitions are in force', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: '_template',
        body: '{{ parts.safety }}',
        reason: 'Drop the instruction part.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  expect(outcome).toStrictEqual({ status: 'error', message: 'no definitions are in force yet' });
});

test('it declares the reason as content, so a rule condition never reads it', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    checkProposal: () => [],
  });

  expect(tool.declaration.content).toStrictEqual(['body', 'changes', 'append', 'reason']);
});

test('it refuses a stale version before recording an edit', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    readSource: ctx.readSource,
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      persona: 'Sketch landscapes.',
      prompts: { compaction: { parts: { instruction: 'Keep links.' }, template: null } },
    }),
    checkProposal: () => [],
  });

  const result = await tool.run(
    buildMockToolCall({
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        version: buildPromptVersion('compaction', undefined),
        part: 'instruction',
        body: 'Keep dates.',
        reason: 'Track deadlines.',
      },
    }),
    buildMockToolContext(),
  );

  expect(result).toMatchObject({
    status: 'error',
    message: expect.stringContaining('prompt.read'),
  });

  const records = await readRecords(ctx.log, { afterSequence: 0 });

  expect(records).toStrictEqual([]);
});

test('it refuses the live version when a pull request holds a later edit', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      persona: 'Keep dates.',
      personaVersion: 'a',
      prompts: {},
    }),
    readSource: () =>
      Promise.resolve({
        approvalID: null,
        hash: 'b',
        persona: 'Keep links.',
        override: undefined,
        pullRequest: { number: 2, url: 'https://example.test/pull/2', revision: 'commit-a' },
      }),
    checkProposal: () => [],
  });

  const result = await tool.run(
    buildMockToolCall({
      tool: 'prompt.edit',
      input: { id: 'persona', version: 'a', append: ' Be brief.', reason: 'Shorten replies.' },
    }),
    buildMockToolContext(),
  );

  expect(result).toMatchObject({
    status: 'error',
    message: expect.stringContaining('pending.version'),
  });

  const records = await readRecords(ctx.log, { afterSequence: 0 });

  expect(records).toStrictEqual([]);
});

test('it refuses to queue an edit when another prompt uses its fixed file', async () => {
  const ctx = await setupTest();

  const tool = buildPromptEditTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'a',
      persona: 'Keep dates.',
      prompts: {},
    }),
    readSource: async () => {
      const source = await ctx.readSource();

      return { ...source, sharedPaths: ['prompts/compaction/instruction.md'] };
    },
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'prompt.edit',
      input: {
        id: 'compaction',
        part: 'instruction',
        version: buildPromptVersion('compaction', undefined),
        body: 'Keep links.',
        reason: 'Retain sources.',
      },
    }),
    buildMockToolContext(),
  );

  expect(outcome).toMatchObject({
    status: 'error',
    message: expect.stringContaining('shared files'),
  });

  const records = await readRecords(ctx.log, { afterSequence: 0 });

  expect(records).toStrictEqual([]);
});
