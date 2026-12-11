import { expect, onTestFinished, test } from 'bun:test';
import { startTestActions } from '@heynixie/actions/test-utils';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { erasureFinishedCodec } from '@heynixie/log/erasure';
import type { RecordKind } from '@heynixie/log/records';
import {
  readRecords,
  removeThreadKindKeys,
  withWriteTransaction,
  writeRecords,
} from '@heynixie/log/records';
import {
  modelRequestStartedCodec,
  modelSessionInvalidatedCodec,
  writeTranscriptInvalidations,
} from '@heynixie/models';
import { buildMockModelProfile } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { setFaultPointHandler } from '@heynixie/tasks/runner';
import type { StepInput } from '@heynixie/tasks/task';
import { createConversationTask, taskStepErroredCodec } from '@heynixie/tasks/task';
import { readTestTaskProgress } from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { startConversationRunner } from '../session/start-conversation-runner';
import { writeSessionInvalidated } from '../session/write-session-invalidated';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import type { ScriptedReply } from '../test-utils/build-scripted-loop-guest';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { buildStubTurnStop } from '../test-utils/build-stub-turn-stop';
import { runNextStep } from '../test-utils/run-next-step';
import type { ImageTally, InStepActions, TurnStop } from '../types';
import type { StartLoopGuest } from './types';

type Runner = Awaited<ReturnType<typeof startConversationRunner>>;

interface RunnerOptions {
  readonly imageBudget?: ImageTally;
  readonly startGuest?: StartLoopGuest;
  readonly spend?: TurnStop;
}

async function setupTest() {
  const tasks = await startTestActions();

  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  await createConversationTask(tasks.context);

  // how many guests had stopped as each call reached the tool endpoint, and the step keys that
  // each call's action lookup took
  const guestStops = { count: 0 };
  const stopsAtCalls: number[] = [];
  const turnStepKeys: (readonly string[])[] = [];

  // the text of each memory query a turn made
  const memoryQueries: string[] = [];

  const tools = buildStubToolEndpoint({
    runApproved: () => Promise.resolve({ status: 'failed', resultSequence: 0 }),
    onCall: (hooks) => {
      stopsAtCalls.push(guestStops.count);
      turnStepKeys.push(hooks.turnStepKeys);
    },
  });

  // one approved call that waits for a step, which writes its outcome to the inbox when it runs
  const approval = { isPending: false };

  // runs inside the session guard, after the runner read the inbox and before the step renders it
  const insideGuard = { run: () => Promise.resolve() };

  const inStepActions: InStepActions = {
    replies: new Map(),
    probePending: async () => {
      await insideGuard.run();

      return approval.isPending;
    },
    run: async (request) => {
      if (!approval.isPending) {
        return [];
      }

      // the attempt's start, which runs the step's check after its lease check
      await withWriteTransaction(tasks.context.log.writer, async (tx) => {
        await request.requireUncut?.(tx);
      });

      approval.isPending = false;

      await request.runCall({
        actionID: 'action-1',
        tool: 'time.now',
        input: {},
        callSequence: 1,
        actionHash: 'sha256:any',
      });

      const [outcome] = await writeInboxRecords(tasks.context, [
        {
          kind: 'action.outcome',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          payload: {
            actionID: 'action-1',
            status: 'failed',
            attempt: 1,
            reason: 'unknown_tool',
            resultSequence: 0,
          },
          erasable: {},
        },
      ]);

      return [{ outcomeSequence: outcome?.sequence ?? 0, reply: null }];
    },
  };

  return {
    ...tasks,
    tools,
    approval,
    insideGuard,
    stopsAtCalls,
    turnStepKeys,
    memoryQueries,
    startRunner: async (replies: readonly ScriptedReply[], options: RunnerOptions = {}) => {
      const scripted = buildScriptedLoopGuest(replies);

      const startCountedGuest: StartLoopGuest = async () => {
        const guest = await scripted.startGuest();

        return {
          ...guest,
          stop: async () => {
            guestStops.count += 1;

            await guest.stop();
          },
        };
      };

      const runner = await startConversationRunner({
        ...(options.imageBudget === undefined ? {} : { imageBudget: options.imageBudget }),
        ...(options.spend === undefined ? {} : { spend: options.spend }),
        context: tasks.context,
        profile: { profile: buildMockModelProfile(), credential: buildMockCredentialRef() },
        store: credentials.store,
        sandboxes: sandboxes.adapter,
        tools: tools.endpoint,
        toolNames: [],
        inStepActions,
        image: 'conversation',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
        getDefinitions: () => ({
          persona: 'You keep the garden log.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memory: () => ({
          readPinnedCore: () => Promise.resolve([]),
          readPinnedCoreUse: () => Promise.resolve({ items: 0, tokens: 0, budget: 2000 }),
          readIndex: () => Promise.resolve({ text: '', items: 0, tokens: 0, budget: 0 }),
          readTurnMemory: (request) => {
            memoryQueries.push(request.text);

            return Promise.resolve({ kind: 'none' });
          },
          readShortIDs: () => Promise.resolve(new Map()),
        }),
        compaction: { summaryTokens: 2000 },
        memorySettings: { ownerName: 'the owner' },
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'the owner',
          agentName: null,
        },
        log: () => {},
        clearFetchPauses: () => {},
        loop: {
          startGuest: options.startGuest ?? startCountedGuest,
          profile: {
            harness: 'loop',
            api: 'anthropic-messages',
            model: 'claude-test-1',
            baseURL: 'http://broker.test/anthropic',
            effort: 'medium',
            cacheLifetime: 'short',
            credential: { kind: 'api_key' },
          },
          unansweredLimit: 3,
          expireAfterMs: 365 * 86_400_000,
        },
      });

      return { scripted, runner };
    },
    sendMessage: async (runner: Runner, text: string) => {
      await writeInboxRecords(tasks.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          erasable: { text },
        },
      ]);

      await runNextStep(tasks.context, runner.runStep);
    },
    runNextStep: (runner: Runner) => runNextStep(tasks.context, runner.runStep),

    // the record that ends a forget of one record, as the erasure runner writes it
    writeForgetFinished: () =>
      writeRecords(tasks.context.log, [
        {
          kind: erasureFinishedCodec.kind,
          definitions: { snapshotHash: 'sha256:test' },
          payload: erasureFinishedCodec.encode({
            erasureID: crypto.randomUUID(),
            kind: 'record',
            targetID: 'record-kale',
            shortID: null,
            by: 'user',
            removedKeys: 1,
          }),
        },
      ]),

    // every record of the log after the sequence, read with its erasable fields
    readAllAfter: async (sequence: number) => {
      const entries = await readRecords(tasks.context.log, { afterSequence: sequence });

      return entries.map((entry) => entry.record);
    },
    writeTaskEndInvalidation: () =>
      writeRecords(tasks.context.log, [
        {
          kind: 'model.session_invalidated',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          payload: modelSessionInvalidatedCodec.encode({ scope: 'task_end' }),
        },
      ]),
    writeForgetInvalidation: () => writeSessionInvalidated(tasks.context, { itemID: 'item-kale' }),

    // the effect that a forget's finish runs in its transaction
    writeTranscriptInvalidations: () =>
      withWriteTransaction(tasks.context.log.writer, (tx) =>
        writeTranscriptInvalidations(
          { log: tasks.context.log, definitions: () => ({ snapshotHash: 'sha256:test' }) },
          tx,
        ),
      ),
    readKinds: async (kinds: readonly RecordKind[]) => {
      const entries = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds,
        thread: 'conversation',
      });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it answers a message and stores the transcript, a kept reply and a finished turn', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.input_added',
    'model.request_started',
    'model.message',
    'model.reply',
    'model.turn_ended',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.input_added', { source: 'inbox' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end', calls: 0 }],
    ['model.reply', { isKept: true }],
    [
      'model.turn_ended',
      { outcome: 'finished', stopReason: 'end', turns: 1, inputTokens: 300, outputTokens: 20 },
    ],
  ]);
});

test('it stores an answer that holds no usage with the estimate, marked as estimated, and spends it', async () => {
  const ctx = await setupTest();

  const { usage: _usage, ...answer } = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([{ kind: 'answer', answer }]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const [requestStarted] = await ctx.readKinds(['model.request_started']);
  const records = await ctx.readKinds(['model.message', 'model.turn_ended']);

  invariant(requestStarted !== undefined, 'the step started its request');

  const inputBytes = modelRequestStartedCodec.decode(requestStarted.payload).inputBytes;
  const estimate = Math.round((inputBytes * 2) / 5);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    [
      'model.message',
      {
        isEstimated: true,
        usage: { uncachedInputTokens: estimate, outputTokens: 0 },
      },
    ],
    ['model.turn_ended', { inputTokens: estimate, outputTokens: 0 }],
  ]);
});

test('it sends the stored transcript as the request input', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  expect(started.scripted.sent.at(0)).toMatchObject({
    type: 'request',
    input: {
      system: expect.stringContaining('You keep the garden log.'),
      messages: [
        { role: 'user' },
        {
          role: 'user',
          content: [{ type: 'text', text: expect.stringContaining('What grows in bed 3?') }],
        },
      ],
    },
  });
});

test('it drops a frame for another request and takes the answer to its own', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.'), staleRequest: 1 },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.message', 'model.turn_ended']);

  expect(records.map((record) => record.kind)).toStrictEqual(['model.message', 'model.turn_ended']);
});

test('it stores the request as failed with the guest error and fails the step when the guest closes with no answer', async () => {
  const ctx = await setupTest();
  const started = await ctx.startRunner([{ kind: 'close' }]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.request_ended',
    'task.failed_turn_spent',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_ended', { outcome: 'failed', error: 'guest', isEstimated: true }],
    ['task.failed_turn_spent', { taskID: 'conversation' }],
    ['task.step_errored', { reason: 'guest' }],
  ]);
});

test('it fails the step on an overflow as on any other failed request, because the loop step compacts nothing yet', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.request_ended', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_ended', { outcome: 'failed', error: 'overflow' }],
    ['task.step_errored', { reason: 'overflow' }],
  ]);
});

test('it stores the request as failed with the guest error when the guest reports an abort that nixie never sent', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'aborted', detail: 'the request was aborted' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.request_ended', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_ended', { outcome: 'failed', error: 'guest' }],
    ['task.step_errored', { reason: 'guest' }],
  ]);
});

test('it opens a transcript and queries memory with no text of a message whose key a forget removed after the runner read the inbox', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Noted.') },
  ]);

  ctx.insideGuard.run = async () => {
    await removeThreadKindKeys(ctx.context.log, {
      thread: 'conversation',
      kinds: ['owner_message'],
      beforeSequence: null,
    });
  };

  await ctx.sendMessage(started.runner, 'The spare key sits under the bed 3 stone.');

  const openings = await ctx.readKinds(['model.transcript_opened']);

  const seen = JSON.stringify({
    queries: ctx.memoryQueries,
    openings: openings.map((record) => record.erasable),
    sent: started.scripted.sent,
  });

  expect({
    queries: ctx.memoryQueries.length,
    openings: openings.length,
    isForgottenSeen: seen.includes('under the bed 3 stone'),
  }).toStrictEqual({ queries: 2, openings: 1, isForgottenSeen: false });
});

test("it keeps the model API's reason for a refused input out of the step error's payload", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'failed',
        error: 'invalid_request',
        detail: 'messages.1: the bed 3 seed order is empty',
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const [errored] = await ctx.readKinds(['task.step_errored']);

  expect({ payload: errored?.payload, erasable: errored?.erasable }).toMatchObject({
    payload: {
      reason: 'invalid_request',
      cause: 'The model API refused this input, so nixie will not send it again.',
    },
    erasable: {
      status: 'readable',
      fields: {
        message: 'the loop step failed: invalid_request: messages.1: the bed 3 seed order is empty',
      },
    },
  });
});

test.each(['refusal', 'output_cap'] as const)(
  'it stores and runs no call of an answer that stopped on %s, and ends the turn',
  async (stop) => {
    const ctx = await setupTest();

    const answer = buildMockLoopAnswer('I will not plant that.');

    const started = await ctx.startRunner([
      {
        kind: 'answer',
        answer: {
          ...answer,
          stop,
          message: {
            ...answer.message,
            content: [
              ...answer.message.content,
              { type: 'call', id: 'call-1', name: 'garden.plant', input: { bed: 3 } },
            ],
          },
        },
      },
    ]);

    await ctx.sendMessage(started.runner, 'Plant nightshade in bed 3.');

    const records = await ctx.readKinds(['model.message', 'tool_called', 'model.turn_ended']);

    expect({
      records: records.map((record) => [record.kind, record.payload]),
      message: records.at(0)?.erasable,
      calls: ctx.stopsAtCalls,
    }).toMatchObject({
      records: [
        ['model.message', { stop, calls: 0 }],
        ['model.turn_ended', { outcome: 'finished' }],
      ],
      message: {
        status: 'readable',
        fields: { message: { content: [{ type: 'text', text: 'I will not plant that.' }] } },
      },
      calls: [],
    });
  },
);

test("it stops the request's guest before the answer's first call runs", async () => {
  const ctx = await setupTest();

  const answer = buildMockLoopAnswer('Checking the clock.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        ...answer,
        stop: 'calls',
        message: {
          ...answer.message,
          content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
        },
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What time is it?');

  expect(ctx.stopsAtCalls).toStrictEqual([1]);
});

test("it gives a new turn's action lookup no step key of the turn before", async () => {
  const ctx = await setupTest();

  const answer = buildMockLoopAnswer('Checking the clock.');

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    {
      kind: 'answer',
      answer: {
        ...answer,
        stop: 'calls',
        message: {
          ...answer.message,
          content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
        },
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'What time is it?');

  const [errored] = await ctx.readKinds(['task.step_errored']);

  invariant(errored !== undefined, 'the call that the stub refused errored the step');

  const secondStep = taskStepErroredCodec.decode(errored.payload).stepKey;

  invariant(secondStep !== undefined, 'the step error names its step');

  expect(ctx.turnStepKeys).toStrictEqual([[secondStep]]);
});

test("it opens a new transcript with a rebuild notice after a forget's invalidation", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.writeForgetInvalidation();
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.transcript_opened', 'model.session_opened']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.transcript_opened', { reason: 'forget' }],
    ['model.session_opened', { kind: 'rebuild', reason: 'forget' }],
  ]);
});

test("it opens a new transcript with no notice after the removal of an ended task's keys", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.writeTaskEndInvalidation();
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.transcript_opened', 'model.session_opened']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.transcript_opened', { reason: 'forget' }],
  ]);
});

test('it keeps one transcript across 2 turns that no invalidation parts', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.transcript_opened', 'model.turn_ended']);

  expect(records.map((record) => record.kind)).toStrictEqual([
    'model.transcript_opened',
    'model.turn_ended',
    'model.turn_ended',
  ]);
});

test('it stores the inbox once when a step that the guest failed runs again', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'close' },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  ctx.clock.advance(60_000);

  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds([
    'model.input_added',
    'model.request_started',
    'model.request_ended',
    'model.turn_ended',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.input_added', { source: 'inbox' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.request_ended', { outcome: 'failed', error: 'guest' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test('it runs an approved call before its request, sends its outcome, and leaves the task waiting', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('The clock call failed.') },
  ]);

  ctx.approval.isPending = true;

  await ctx.sendMessage(started.runner, 'Did the clock call run?');

  const progress = await readTestTaskProgress(ctx.context, 'conversation');

  expect({
    approved: ctx.tools.approved.length,
    input: JSON.stringify(started.scripted.sent.at(0)),
    state: progress.state,
  }).toMatchObject({
    approved: 1,
    input: expect.stringContaining('the tool is not one nixie knows'),
    state: 'waiting',
  });
});

test('it runs no approved call in a step that a forget cut after its claim, and the next step runs the call once', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('The clock call failed.') },
  ]);

  ctx.approval.isPending = true;

  ctx.insideGuard.run = async () => {
    ctx.insideGuard.run = () => Promise.resolve();

    await ctx.writeForgetFinished();
  };

  await ctx.sendMessage(started.runner, 'Did the clock call run?');

  const approvedInCut = ctx.tools.approved.length;

  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds(['task.step_errored', 'task.step_interrupted']);

  expect({
    approvedInCut,
    approved: ctx.tools.approved.length,
    endings: records.map((record) => [record.kind, record.payload['isHeld'] ?? null]),
  }).toStrictEqual({
    approvedInCut: 0,
    approved: 1,
    endings: [['task.step_interrupted', true]],
  });
});

test('it refuses the first opening of a step that a forget cut before it wrote any, ends the step held, and the next step opens the transcript', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  ctx.insideGuard.run = async () => {
    ctx.insideGuard.run = () => Promise.resolve();

    await ctx.writeForgetFinished();
  };

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const cut = await ctx.readKinds([
    'model.transcript_opened',
    'task.step_errored',
    'task.step_interrupted',
  ]);

  const sentInCut = started.scripted.sent.length;

  await ctx.runNextStep(started.runner);

  const openings = await ctx.readKinds(['model.transcript_opened']);

  expect({
    cut: cut.map((record) => [record.kind, record.payload['isHeld'] ?? null]),
    sentInCut,
    openings: openings.map((record) => record.payload['reason']),
  }).toStrictEqual({
    cut: [['task.step_interrupted', true]],
    sentInCut: 0,
    openings: ['first'],
  });
});

test('it ends a step held with no step error when its spend check fails after a forget finished', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    {
      spend: buildStubTurnStop({
        checkTurns: async () => {
          await ctx.writeForgetFinished();

          throw new Error('the turn count read failed');
        },
      }),
    },
  );

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const endings = await ctx.readKinds([
    'task.step_committed',
    'task.step_errored',
    'task.step_interrupted',
  ]);

  expect(endings.map((record) => [record.kind, record.payload['isHeld'] ?? null])).toStrictEqual([
    ['task.step_interrupted', true],
  ]);
});

test('it stores the records of a step claimed after a forget finished, with no hold', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.writeForgetFinished();
  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.message',
    'model.reply',
    'model.turn_ended',
    'task.step_interrupted',
    'task.step_committed',
  ]);

  expect(records.map((record) => record.kind)).toStrictEqual([
    'model.transcript_opened',
    'model.message',
    'model.reply',
    'model.turn_ended',
    'task.step_committed',
  ]);
});

test("it keeps a turn's kept reply readable after a forget's finish shreds the transcript, and the next transcript's history holds it", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.writeTranscriptInvalidations();
  await ctx.writeForgetFinished();
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [reply] = await ctx.readKinds(['model.reply']);
  const [message] = await ctx.readKinds(['model.message']);

  expect({
    reply: reply?.erasable.status === 'readable' ? reply.erasable.fields : null,
    message: message?.erasable.status,
    isInHistory: JSON.stringify(started.scripted.sent.at(1)).includes('Bed 3 holds kale.'),
  }).toStrictEqual({
    reply: expect.objectContaining({ text: 'Bed 3 holds kale.' }),
    message: 'shredded',
    isInHistory: true,
  });
});

test('it removes the keys before the newest opening when a kill cut the step that wrote it', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const [opening] = await ctx.readKinds(['model.transcript_opened']);

  invariant(opening?.erasable.status === 'readable', 'the first opening is readable');

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.transcript_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: opening.payload,
      erasable: opening.erasable.fields,
    },
  ]);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first] = await ctx.readKinds(['model.message']);

  expect(first?.erasable.status).toBe('shredded');
});

test('it sends the text of every unread message, however many images they hold', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Both plans fit the bed.') }],
    { imageBudget: { bytes: 1_000_000, count: 1 } },
  );

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The first plan.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'The second plan.' },
      attachments: [new Uint8Array(6).fill(2)],
    },
  ]);

  await ctx.runNextStep(started.runner);

  const sent = JSON.stringify(started.scripted.sent.at(0));

  expect(sent).toIncludeMultiple(['The first plan.', 'The second plan.']);
});

test('it stores the request as failed with the guest error and fails the step when no guest starts', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([], {
    startGuest: () => Promise.reject(new Error('the sandbox has no room for a guest')),
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.request_ended', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_ended', { outcome: 'failed', error: 'guest' }],
    ['task.step_errored', { reason: 'guest' }],
  ]);
});

test("it holds the commit of a step with nothing unread once a forget finishes after the step's claim", async () => {
  const ctx = await setupTest();
  const started = await ctx.startRunner([]);

  // a later call replaces an earlier one, as the task runner keeps it
  const holds: Parameters<StepInput['holdEndingsWhen']>[0][] = [];

  const result = await started.runner.runStep({
    run: null,
    taskID: 'conversation',
    stepKey: 'conversation:4',
    startSequence: 1,
    holdEndingsWhen: (hold) => {
      holds.splice(0, holds.length, hold);
    },
    lease: {
      kind: 'task',
      workID: 'conversation',
      holder: 'runner-1',
      generation: 1,
      epoch: 1,
      expiresAt: Date.now() + 60_000,
    },
    inbox: [],
    wake: { hop: 0, cause: { kind: 'carried' } },
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  });

  await ctx.writeForgetFinished();

  const isHeld = await withWriteTransaction(ctx.context.log.writer, (tx) =>
    Promise.all(holds.map((hold) => hold(tx))),
  );

  expect({ next: result.next, isHeld }).toStrictEqual({ next: 'wait', isHeld: [true] });
});

test('it ends a failed step held, with no step error, when a session cleanup aborts it after the step checked its own signal', async () => {
  const ctx = await setupTest();
  const started = await ctx.startRunner([{ kind: 'close' }]);

  const cleanups: Promise<void>[] = [];

  setFaultPointHandler(async (id, fault) => {
    if (id === 'loop.step.threw' && fault.id === 'conversation') {
      cleanups.push(started.runner.cleanupSessions({ itemID: 'item-kale' }));

      // the cleanup aborts the step once its read of the held sandbox resolves, a microtask later
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await Promise.all(cleanups);

  const records = await ctx.readKinds(['task.step_errored', 'task.step_interrupted']);

  expect(records.map((record) => [record.kind, record.payload['isHeld'] ?? null])).toStrictEqual([
    ['task.step_interrupted', true],
  ]);
});

test("it stores no step error of a failed conversation step once a forget finishes before the step error, and no later record holds the guest's detail", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'failed',
        error: 'invalid_request',
        detail: 'the seed catalogue is too long',
      },
    },
  ]);

  const finished: number[] = [];

  setFaultPointHandler(async (id, fault) => {
    if (id === 'loop.step.threw' && fault.id === 'conversation') {
      const [written] = await ctx.writeForgetFinished();

      invariant(written !== undefined, 'the finish was written');

      finished.push(written.sequence);
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const [finishedAt] = finished;

  invariant(finishedAt !== undefined, 'the forget finished during the step');

  const after = await ctx.readAllAfter(finishedAt);
  const progress = await readTestTaskProgress(ctx.context, 'conversation');

  expect({
    state: progress.state,
    kinds: after.map((record) => record.kind),
    holdsDetail: after.some((record) =>
      JSON.stringify(record).includes('the seed catalogue is too long'),
    ),
  }).toStrictEqual({
    state: 'ready',
    kinds: ['task.step_interrupted', 'task.lease_expired'],
    holdsDetail: false,
  });
});
