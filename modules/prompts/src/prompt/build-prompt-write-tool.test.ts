import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import type { CheckPromptProposal } from '../types';
import { buildPromptWriteTool } from './build-prompt-write-tool';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-prompt-write-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return { log: { writer, deploymentKey, projections: [] } };
}

test("it records no proposal when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({ snapshotHash: 'snapshot-a', personaVersion: 'persona-a', prompts: {} }),
    checkProposal: () => [],
  });

  const outcome = await tool
    .run(
      buildMockToolCall({
        callID: 'call-1',
        tool: 'prompt.write',
        input: {
          id: 'compaction',
          entry: { safety: 'prompts/compaction-safety.md' },
          files: [
            { path: 'prompts/compaction-safety.md', text: 'Answer with the summary alone.\n' },
          ],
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

test("it records a proposal on the caller's thread and returns its short ID", async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({ snapshotHash: 'snapshot-a', personaVersion: 'persona-a', prompts: {} }),
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.write',
      input: {
        id: 'compaction',
        entry: { safety: 'prompts/compaction-safety.md' },
        files: [{ path: 'prompts/compaction-safety.md', text: 'Answer with the summary alone.\n' }],
        reason: 'The summaries ramble past the word target.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['prompts.override_proposed'],
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      status: 'pending',
      proposalID: expect.stringMatching(/^[a-z0-9]{10}$/u),
      message: expect.stringMatching(/^pending approval as [a-z0-9]{10}$/u),
    },
  });

  invariant(outcome.status === 'ok');

  expect(records.map((entry) => entry.record)).toMatchObject([
    {
      kind: 'prompts.override_proposed',
      thread: 'conversation',
      definitions: { snapshotHash: 'snapshot-a', personaVersion: 'persona-a' },
      payload: {
        proposalID: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        promptID: 'compaction',
        proposalHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
        baseHash: null,
        entry: { safety: 'prompts/compaction-safety.md' },
        files: [{ path: 'prompts/compaction-safety.md', text: 'Answer with the summary alone.\n' }],
        reason: 'The summaries ramble past the word target.',
        provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
      },
    },
  ]);
});

test('it records the hash of the override in force as the base of the proposal', async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({
      snapshotHash: 'snapshot-a',
      personaVersion: 'persona-a',
      prompts: { compaction: { parts: { safety: 'Answer in one line.' }, template: null } },
    }),
    checkProposal: () => [],
  });

  await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.write',
      input: {
        id: 'compaction',
        entry: { safety: 'prompts/compaction-safety.md' },
        files: [{ path: 'prompts/compaction-safety.md', text: 'Answer with the summary alone.\n' }],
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
    { path: 'prompts/draft.md', reason: 'no part of prompts.compaction reads the file' },
  ]);

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({ snapshotHash: 'snapshot-a', personaVersion: 'persona-a', prompts: {} }),
    checkProposal,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.write',
      input: {
        id: 'compaction',
        entry: { tone: 'prompts/compaction-tone.md' },
        files: [{ path: 'prompts/draft.md', text: 'Be warm.\n' }],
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
    entry: { tone: 'prompts/compaction-tone.md' },
    files: [{ path: 'prompts/draft.md', text: 'Be warm.\n' }],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'the override fails the definitions checks: nixie.yaml: prompts.compaction: the prompt has no part tone; prompts/draft.md: no part of prompts.compaction reads the file',
  });

  expect(records).toStrictEqual([]);
});

test('it refuses a proposal with no reason', async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => ({ snapshotHash: 'snapshot-a', personaVersion: 'persona-a', prompts: {} }),
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.write',
      input: {
        id: 'compaction',
        entry: { _template: '{{ parts.safety }}' },
        files: [],
        reason: '  ',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'a proposal needs a reason, in a sentence',
  });
});

test('it refuses a proposal before any definitions are in force', async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    checkProposal: () => [],
  });

  const outcome = await tool.run(
    buildMockToolCall({
      callID: 'call-1',
      tool: 'prompt.write',
      input: {
        id: 'compaction',
        entry: { _template: '{{ parts.safety }}' },
        files: [],
        reason: 'Drop the instruction part.',
      },
    }),
    buildMockToolContext({ run: { runID: 'run-1' } }),
  );

  expect(outcome).toStrictEqual({ status: 'error', message: 'no definitions are in force yet' });
});

test('it declares the reason as content, so a rule condition never reads it', async () => {
  const ctx = await setupTest();

  const tool = buildPromptWriteTool({
    log: ctx.log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => null,
    checkProposal: () => [],
  });

  expect(tool.declaration.content).toStrictEqual(['reason']);
});
