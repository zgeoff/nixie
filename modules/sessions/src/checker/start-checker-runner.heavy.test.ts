import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords } from '@heynixie/log/records';
import { bindHarness } from '@heynixie/models';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { createProcessSandboxAdapter, sandboxSizes } from '@heynixie/sandbox';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { startScriptedModel, waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { startLoopGuest } from '../loop/start-loop-guest';
import type { LoopGuest } from '../loop/types';
import { buildGuestCommand } from '../task/build-guest-command';
import type { CheckerRunnerOptions } from './start-checker-runner';
import { startCheckerRunner } from './start-checker-runner';

// The loop guest from source in the process sandbox, against the scripted model API, on a profile
// with prices.
async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const recorder = await setupTestRecorder();
  const rootDir = await mkdtemp(join(tmpdir(), 'nixie-loop-checker-'));

  stack.defer(() => rm(rootDir, { recursive: true, force: true }));

  const model = startScriptedModel();

  stack.defer(() => model.stop());

  const sandboxes = createProcessSandboxAdapter({
    recorder: recorder.recorder,
    rootDir,
    toolTarget: () => ({ path: join(rootDir, 'tools.sock') }),
  });

  stack.defer(async () => {
    const left = await sandboxes.list('checker');

    await Promise.all(left.map((sandbox) => sandbox.destroy()));
  });

  // the model is one that the guest's provider package lists
  const profile = buildMockLoopProfile({
    id: 'checker-loop',
    model: 'claude-sonnet-5-5',
    baseURL: model.url,
    effort: 'low',
    prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const log = mock<CheckerRunnerOptions['log']>();

  // every guest the checker started, which a test can stop as a kill of its process does
  const guests: LoopGuest[] = [];

  const check = await startCheckerRunner({
    profile: { profile, credential: buildMockCredentialRef() },
    store: credentials.store,
    sandboxes,
    image: 'nixie-loop-0123456789ab',
    limits: sandboxSizes[bindHarness(profile).sizeRows.systemTask],
    command: buildGuestCommand(sandboxes, bindHarness(profile).guest, 'check'),
    timeoutMs: 60_000,
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    startGuest: async (sandbox, command) => {
      const guest = await startLoopGuest(sandbox, command);

      guests.push(guest);

      return guest;
    },
    log,
  });

  return {
    model,
    log,
    guests,
    check,
    readRecordKinds: async () => {
      const entries = await readRecords(recorder.log, { afterSequence: 0 });

      return entries.map((entry) => entry.record.kind);
    },
  };
}

test('it gives the verdict of an answer that fits the schema, and asks the model API for that schema', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: '{"reason":"Stated.","verdict":"asserted"}' });

  const answer = await ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect({
    answer,
    format: ctx.model.requests.map((request) => request.body?.['output_config']),
  }).toStrictEqual({
    answer: { verdict: 'asserted', reason: 'Stated.', model: 'claude-sonnet-5-5', failure: null },
    format: [
      {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              reason: { type: 'string' },
              verdict: { type: 'string', enum: ['asserted', 'not_asserted', 'unsure'] },
            },
            required: ['reason', 'verdict'],
            additionalProperties: false,
          },
        },
      },
    ],
  });
});

test('it gives unsure for an answer off the schema', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'It is stated, so asserted.' });

  const answer = await ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(answer).toMatchObject({ verdict: 'unsure', failure: 'unreadable' });
});

test('it gives unsure when the model API fails the request', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ failure: { status: 400, message: 'the request is malformed' } });

  const answer = await ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(answer).toMatchObject({ verdict: 'unsure', failure: 'error' });
});

test('it gives unsure for a guest killed while the model API holds its request', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    text: '{"reason":"Stated.","verdict":"asserted"}',
    gate: new Promise(() => {}),
  });

  const pending = ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  await waitForCondition(() => ctx.model.requests.length === 1);

  await Promise.all(ctx.guests.map((guest) => guest.stop()));

  const answer = await pending;

  expect(answer).toMatchObject({ verdict: 'unsure', failure: 'error' });
});

test('it runs 2 checks at once in 2 guest processes', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      text: '{"reason":"Stated.","verdict":"asserted"}',
      when: (body) => JSON.stringify(body.messages).includes('Fridays'),
    },
    {
      text: '{"reason":"Unsaid.","verdict":"not_asserted"}',
      when: (body) => JSON.stringify(body.messages).includes('Sundays'),
    },
  );

  const answers = await Promise.all([
    ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' }),
    ctx.check({ prompt: 'Check it.', input: 'I row on Sundays' }),
  ]);

  expect({
    verdicts: answers.map((answer) => answer.verdict),
    guests: ctx.guests.length,
  }).toStrictEqual({ verdicts: ['asserted', 'not_asserted'], guests: 2 });
});

test('it logs the priced usage of a check, and writes no transcript record', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    text: '{"reason":"Stated.","verdict":"asserted"}',
    usage: { input_tokens: 1000, output_tokens: 100 },
  });

  await ctx.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  // 1000 input tokens at $3 and 100 output tokens at $15, each per million tokens; the sandbox's own
  // records are the only ones a check writes
  expect({
    logged: ctx.log.mock.calls.filter(([event]) => event === 'checker.timed'),
    kinds: await ctx.readRecordKinds(),
  }).toStrictEqual({
    logged: [
      [
        'checker.timed',
        {
          request: 1,
          outcome: 'answer',
          spawnMs: expect.toBeNumber(),
          replyMs: expect.toBeNumber(),
          totalMs: expect.toBeNumber(),
          costUSD: (1000 * 3 + 100 * 15) / 1_000_000,
        },
      ],
    ],
    kinds: ['sandbox.created', 'sandbox.granted'],
  });
});
