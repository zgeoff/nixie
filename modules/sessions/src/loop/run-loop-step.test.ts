import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { startTestActions } from '@heynixie/actions/test-utils';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { erasureFinishedCodec } from '@heynixie/log/erasure';
import type { RecordKind } from '@heynixie/log/records';
import {
  readRecordAttachments,
  readRecords,
  removeThreadKindKeys,
  withWriteTransaction,
  writeRecords,
} from '@heynixie/log/records';
import {
  bindHarness,
  inputAddedFieldsSchema,
  modelInputAddedCodec,
  modelSessionInvalidatedCodec,
  writeTranscriptInvalidations,
} from '@heynixie/models';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { readInbox, writeInboxRecords } from '@heynixie/tasks/inbox';
import { setFaultPointHandler } from '@heynixie/tasks/runner';
import type { StepInput } from '@heynixie/tasks/task';
import {
  conversationTaskID,
  createConversationTask,
  taskStepErroredCodec,
} from '@heynixie/tasks/task';
import { readTestTaskProgress } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startConversationRunner } from '../session/start-conversation-runner';
import { writeSessionInvalidated } from '../session/write-session-invalidated';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import type { ScriptedReply } from '../test-utils/build-scripted-loop-guest';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { buildStubTurnStop } from '../test-utils/build-stub-turn-stop';
import { runNextStep } from '../test-utils/run-next-step';
import { ModelAPIError } from '../turn/model-api-error';
import type { ImageTally, InStepActions, TurnStop } from '../types';
import type { StartLoopGuest } from './types';

type Runner = Awaited<ReturnType<typeof startConversationRunner>>;

interface RunnerOptions {
  readonly startGuest?: StartLoopGuest;
  readonly spend?: TurnStop;

  // the loop profile's image limit, which keeps its default unless a test gives one
  readonly images?: ImageTally;

  // the loop profile's model, which stays claude-test-1 unless a test gives one
  readonly model?: string;

  // the most bytes of one frame to the guest, which keeps the decoder's limit unless a test gives one
  readonly frameLimitBytes?: number;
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

  // the sandboxes destroyed when each session cleanup cleared the fetch pauses, once the step that
  // it aborted had ended
  const destroyedAtClears: (readonly string[])[] = [];

  const tools = buildStubToolEndpoint({
    runApproved: () => Promise.resolve({ status: 'failed', resultSequence: 0 }),
    onCall: (hooks) => {
      stopsAtCalls.push(guestStops.count);
      turnStepKeys.push(hooks.turnStepKeys);
    },
  });

  // one approved call that waits for a step, which writes its outcome to the inbox when it runs; a
  // test that sets `images` gets a call that ran and returned those images
  const approval: { isPending: boolean; images: readonly Uint8Array[] | null } = {
    isPending: false,
    images: null,
  };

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

      const images = approval.images;

      if (images !== null) {
        const [result] = await writeRecords(tasks.context.log, [
          {
            kind: 'tool_result',
            definitions: { snapshotHash: 'sha256:test' },
            thread: 'conversation',
            payload: {
              callID: 'call-1',
              runID: 'conversation',
              toolUseID: null,
              outcome: 'result',
              actionID: 'action-1',
              sources: { text: 'owner_data' },
            },
            erasable: { result: { taken: true } },
            contentSource: 'owner_data',
          },
        ]);

        const [done] = await writeInboxRecords(tasks.context, [
          {
            kind: 'action.outcome',
            definitions: { snapshotHash: 'sha256:test' },
            thread: 'conversation',
            payload: {
              actionID: 'action-1',
              status: 'done',
              attempt: 1,
              reason: null,
              resultSequence: result?.sequence ?? 0,
            },
            erasable: {},
          },
        ]);

        const reply = {
          result: { taken: true },
          images: images.map((bytes) => ({ mediaType: 'image/png', bytes })),
        };

        return [{ outcomeSequence: done?.sequence ?? 0, reply }];
      }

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
    sandboxes,
    tools,
    approval,
    insideGuard,
    stopsAtCalls,
    turnStepKeys,
    memoryQueries,
    destroyedAtClears,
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

      const profile = buildMockLoopProfile({
        model: options.model ?? 'claude-test-1',
        baseURL: 'http://broker.test/anthropic',
        effort: 'medium',
        ...(options.images === undefined ? {} : { images: options.images }),
      });

      const runner = await startConversationRunner({
        ...(options.spend === undefined ? {} : { spend: options.spend }),
        context: tasks.context,

        harness: bindHarness(profile),
        profile: {
          profile,
          credential: buildMockCredentialRef(),
        },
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
        compaction: { summaryTokens: 2000, recentTokens: 20_000 },
        memorySettings: { ownerName: 'the owner' },
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'the owner',
          agentName: null,
        },
        log: () => {},
        clearFetchPauses: () => {
          destroyedAtClears.push([...sandboxes.destroyed]);
        },
        loop: {
          startGuest: options.startGuest ?? startCountedGuest,
          unansweredLimit: 3,
          expireAfterMs: 365 * 86_400_000,
          ...(options.frameLimitBytes === undefined
            ? {}
            : { frameLimitBytes: options.frameLimitBytes }),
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

      return runNextStep(tasks.context, runner.runStep);
    },

    // a message with a PNG image for each of the bytes, then the step that reads it
    sendImages: async (
      runner: Runner,
      text: string,
      images: readonly Uint8Array<ArrayBuffer>[],
    ) => {
      await writeInboxRecords(tasks.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          payload: { images: images.map(() => ({ mediaType: 'image/png' })) },
          erasable: { text },
          attachments: images,
        },
      ]);

      return runNextStep(tasks.context, runner.runStep);
    },
    runNextStep: (runner: Runner) => runNextStep(tasks.context, runner.runStep),
    readChanges: () => readInbox(tasks.context, conversationTaskID),
    changeCompany: (hasCompany: boolean, version: number) =>
      writeInboxRecords(tasks.context, [
        {
          kind: 'conversation.surroundings',
          thread: 'conversation',
          definitions: tasks.context.definitions(),
          payload: { hasCompany, version },
        },
      ]),
    readAttachments: async (sequence: number) => {
      const found = await readRecordAttachments(tasks.context.log, [sequence]);

      return found.get(sequence);
    },

    // the outcomes whose approved call's reply the runners still hold in memory
    readHeldReplies: () => [...inStepActions.replies.keys()],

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

test('it opens with the latest company choice once and acknowledges the pending changes', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Understood.') },
  ]);

  await ctx.changeCompany(true, 1);
  await ctx.changeCompany(false, 2);
  await ctx.changeCompany(true, 3);
  await ctx.runNextStep(started.runner);

  const request = JSON.stringify(started.scripted.sent.at(0));

  expect(request.match(/The owner has company\.|I have company/gu)).toStrictEqual([
    'The owner has company.',
  ]);

  const remaining = await ctx.readChanges();

  expect(remaining).toStrictEqual([]);
});

test('it delivers changes after opening in order at the next inbox read', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Understood.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Thanks.') },
  ]);

  await ctx.sendMessage(started.runner, 'Hello.');
  await ctx.changeCompany(true, 1);
  await ctx.changeCompany(false, 2);
  await ctx.runNextStep(started.runner);

  const request = JSON.stringify(started.scripted.sent.at(1));

  expect(
    request.match(/The owner has company\.|The owner turned off ‘I have company’\./gu),
  ).toStrictEqual(['The owner has company.', 'The owner turned off ‘I have company’.']);
});

test('it opens after compaction with the latest company choice once', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('All done.');

  const started = await ctx.startRunner([
    { kind: 'answer', answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } } },
    { kind: 'answer', answer: buildMockLoopAnswer('The watering is done.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Thanks.') },
  ]);

  await ctx.sendMessage(started.runner, 'Water the ferns.');
  await ctx.changeCompany(true, 1);
  await ctx.runNextStep(started.runner);

  const request = JSON.stringify(started.scripted.sent.at(2));

  expect(request.match(/The owner has company\.|I have company/gu)).toStrictEqual([
    'The owner has company.',
  ]);
});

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
    ['model.reply', { messageID: expect.any(String), readSequences: [expect.any(Number)] }],
    [
      'model.turn_ended',
      { outcome: 'finished', stopReason: 'end', turns: 1, inputTokens: 300, outputTokens: 20 },
    ],
  ]);
});

test('it keeps progress text beside a tool call without marking the message answered', async () => {
  const ctx = await setupTest();

  const answer = buildMockLoopAnswer('I will check the clock.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        ...answer,
        stop: 'calls',
        message: {
          ...answer.message,
          content: [
            ...answer.message.content,
            { type: 'call', id: 'clock', name: 'time.now', input: {} },
          ],
        },
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'When does the next hour start?');

  const [reply] = await ctx.readKinds(['model.reply']);

  invariant(reply !== undefined && reply.erasable.status === 'readable');

  expect(reply.erasable.fields).toMatchObject({ text: 'I will check the clock.' });
  expect(reply.payload).not.toHaveProperty('readSequences');
});

test('it removes the sandbox of a guest whose stop never ends, and the next turn starts its guest in a new one', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  const stops = { count: 0 };
  const guestSandboxes: string[] = [];

  const started = await ctx.startRunner([], {
    startGuest: async (sandbox) => {
      guestSandboxes.push(sandbox.id);

      const guest = await scripted.startGuest();

      return {
        ...guest,
        stop: () => {
          stops.count += 1;

          return stops.count === 1 ? new Promise<void>(() => {}) : guest.stop();
        },
      };
    },
  });

  const sending = ctx.sendMessage(started.runner, 'What grows in bed 3?');

  await waitForCondition(() => stops.count > 0 && ctx.clock.delays.includes(5000));

  ctx.clock.advance(5000);

  await sending;

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first, second] = guestSandboxes;

  invariant(first !== undefined && second !== undefined, 'two guests started');

  expect({ destroyed: ctx.sandboxes.destroyed, isNewSandbox: first !== second }).toStrictEqual({
    destroyed: [first],
    isNewSandbox: true,
  });
});

test("it retires the conversation's sandbox on a forget, with no purge guest, and the next turn starts its guest in a new one", async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  const guestSandboxes: string[] = [];

  const started = await ctx.startRunner([], {
    startGuest: (sandbox) => {
      guestSandboxes.push(sandbox.id);

      return scripted.startGuest();
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await started.runner.cleanupSessions({ itemID: 'item-kale' });
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first, second] = guestSandboxes;

  invariant(first !== undefined && second !== undefined, 'two guests started');

  expect({
    destroyed: ctx.sandboxes.destroyed,
    isNewSandbox: first !== second,
  }).toStrictEqual({ destroyed: [first], isNewSandbox: true });
});

test('it retires on a forget an older sandbox of the conversation that still lists, beside the one the runner holds', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  const guestSandboxes: string[] = [];

  const started = await ctx.startRunner([], {
    startGuest: (sandbox) => {
      guestSandboxes.push(sandbox.id);

      return scripted.startGuest();
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const leftover = await ctx.sandboxes.adapter.create(
    buildMockSandboxSpec({ kind: 'conversation', owner: conversationTaskID }),
  );

  await started.runner.cleanupSessions({ itemID: 'item-kale' });

  expect(ctx.sandboxes.destroyed.toSorted()).toStrictEqual(
    [...guestSandboxes, leftover.id].toSorted(),
  );
});

test('it stores an answer that holds no usage with no usage, and counts nothing for it', async () => {
  const ctx = await setupTest();

  const { usage: _usage, ...answer } = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([{ kind: 'answer', answer }]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.message', 'model.turn_ended']);

  expect(
    records.map((record) => ({
      kind: record.kind,
      usage: record.payload['usage'],
      isEstimated: record.payload['isEstimated'],
      inputTokens: record.payload['inputTokens'],
      outputTokens: record.payload['outputTokens'],
    })),
  ).toStrictEqual([
    {
      kind: 'model.message',
      usage: undefined,
      isEstimated: undefined,
      inputTokens: undefined,
      outputTokens: undefined,
    },
    {
      kind: 'model.turn_ended',
      usage: undefined,
      isEstimated: undefined,
      inputTokens: 0,
      outputTokens: 0,
    },
  ]);
});

test('it compacts at a turn start from the context of the newest answer that reported usage, when the answer after it reported none', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');
  const { usage: _usage, ...unreported } = buildMockLoopAnswer('Bed 4 holds leeks.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'the model is busy' },
    },
    { kind: 'answer', answer: unreported },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked about beds 3 and 4.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 5 holds garlic.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');
  await ctx.sendMessage(started.runner, 'And bed 5?');

  const summaries = await ctx.readKinds(['model.session_summarized']);

  expect(summaries.map((record) => record.payload)).toMatchObject([
    { trigger: 'threshold', contextSize: 170_020 },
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
    ['model.request_ended', { outcome: 'failed', error: 'guest' }],
    ['task.failed_turn_spent', { taskID: 'conversation', dollars: 0 }],
    ['task.step_errored', { reason: 'guest' }],
  ]);

  expect(records.at(0)?.payload['usage']).toBeUndefined();
});

test("it sums up a transcript at the threshold before the turn's request, and sends that request on a transcript that opens with the summary", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');
  const summary = buildMockLoopAnswer('You asked what grows in bed 3, and it holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { ...summary, usage: { ...summary.usage, uncachedInputTokens: 5000 } },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.input_added',
    'model.request_started',
    'model.message',
    'model.reply',
    'model.session_summarized',
    'model.session_opened',
    'model.compaction_failed',
    'model.turn_ended',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.input_added', { source: 'inbox' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end' }],
    ['model.reply', { messageID: expect.any(String) }],
    ['model.turn_ended', { outcome: 'finished', contextSize: 170_020 }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.message', { stop: 'end' }],
    [
      'model.session_summarized',
      {
        trigger: 'threshold',
        contextSize: 170_020,
        summaryTokens: 13,
        isCut: false,
        usage: { inputTokens: 5000, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ],
    ['model.transcript_opened', { reason: 'compaction', summary: records.at(8)?.sequence }],
    ['model.input_added', { source: 'inbox' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end' }],
    ['model.reply', { messageID: expect.any(String) }],
    [
      'model.turn_ended',
      { outcome: 'finished', turns: 2, inputTokens: 300, outputTokens: 20, contextSize: 320 },
    ],
  ]);
});

test("it sends the compaction the transcript's last request and answer with the instruction after it, and the next request the summary, the recent exchange and the new message", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('You asked what grows in bed 3, and it holds kale.'),
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first, compaction, request] = started.scripted.sent;

  const [firstMessage] = await ctx.readKinds(['model.message']);

  invariant(
    first?.type === 'request' && compaction?.type === 'request',
    'the guest got 2 requests',
  );

  const text = JSON.stringify(request);
  const sentMessages = first.input.messages;

  expect({
    cacheKey: compaction.input.cacheKey === first.input.cacheKey,
    system: compaction.input.system === first.input.system,
    tools: compaction.input.tools,
    isPrefixKept:
      JSON.stringify(compaction.input.messages.slice(0, sentMessages.length)) ===
      JSON.stringify(sentMessages),
    messages: compaction.input.messages.slice(sentMessages.length),
    hasSummary: text.includes('You asked what grows in bed 3, and it holds kale.'),
    hasNewMessage: text.includes('And bed 4?'),
    hasRecentAnswer: text.includes('Bed 3 holds kale.'),
    firstMessage: firstMessage?.erasable.status,
  }).toStrictEqual({
    cacheKey: true,
    system: true,
    tools: first.input.tools,
    isPrefixKept: true,
    messages: [
      expect.objectContaining({ role: 'assistant' }),
      { role: 'user', content: [{ type: 'text', text: expect.stringContaining('compaction') }] },
    ],
    hasSummary: true,
    hasNewMessage: true,
    hasRecentAnswer: true,
    firstMessage: 'shredded',
  });
});

test("it rebuilds for an overflow on a turn's first request with no model call, stores the message again on the new transcript, and never sends the input that overflowed", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.input_added',
    'model.request_started',
    'model.request_ended',
    'model.message',
    'model.session_summarized',
    'model.session_opened',
    'model.turn_ended',
    'task.step_errored',
  ]);

  const turnRequests = records.filter(
    (record) => record.kind === 'model.request_started' && record.payload['purpose'] === 'turn',
  );

  expect({
    records: records.map((record) => [record.kind, record.payload]),
    isResent: turnRequests.at(0)?.payload['inputHash'] === turnRequests.at(1)?.payload['inputHash'],
    requests: started.scripted.sent.length,
    oldOpening: records.at(0)?.erasable.status,
  }).toMatchObject({
    records: [
      ['model.transcript_opened', { reason: 'first' }],
      ['model.input_added', { source: 'inbox', read: [expect.any(Number)] }],
      ['model.request_started', { purpose: 'turn' }],
      ['model.request_ended', { outcome: 'failed', error: 'overflow' }],
      ['model.transcript_opened', { reason: 'overflow', summary: null }],
      ['model.session_opened', { kind: 'rebuild', reason: 'overflow' }],
      ['model.input_added', { source: 'inbox', read: records.at(1)?.payload['read'] }],
      ['model.request_started', { purpose: 'turn' }],
      ['model.message', { stop: 'end' }],
      ['model.turn_ended', { outcome: 'finished' }],
    ],
    isResent: false,
    requests: 2,
    oldOpening: 'shredded',
  });
});

test("it stores a compaction answer that holds no usage with no usage, and leaves the summary's spend out", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');
  const { usage: _usage, ...summary } = buildMockLoopAnswer('You asked what grows in bed 3.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    { kind: 'answer', answer: summary },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.message',
    'model.session_summarized',
  ]);

  const compaction = records.find(
    (record) =>
      record.kind === 'model.request_started' && record.payload['purpose'] === 'compaction',
  );

  invariant(compaction !== undefined, 'the step sent a compaction');

  expect(
    records
      .filter(
        (record) =>
          record.kind !== 'model.request_started' && record.sequence > compaction.sequence,
      )
      .map((record) => ({
        kind: record.kind,
        request: record.payload['request'],
        usage: record.payload['usage'],
        dollars: record.payload['dollars'],
      })),
  ).toStrictEqual([
    { kind: 'model.message', request: compaction.sequence, usage: undefined, dollars: undefined },
    { kind: 'model.session_summarized', request: undefined, usage: undefined, dollars: undefined },
    {
      kind: 'model.message',
      request: expect.any(Number),
      usage: expect.any(Object),
      dollars: undefined,
    },
  ]);
});

test('it holds the turn with overflow_after_compaction when the request after a compaction overflows, and rebuilds once before it waits', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked what grows in bed 3.') },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'Here is the whole seed catalogue.');

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.request_started', { purpose: 'turn' }],
    ['task.step_errored', { reason: 'overflow_after_compaction', nextState: 'waiting' }],
  ]);
});

test("it sends nothing and holds the turn again when the newest transcript's first turn request overflowed after its compaction", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked what grows in bed 3.') },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'Here is the whole seed catalogue.');
  await ctx.sendMessage(started.runner, 'Did that arrive?');

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload['reason'] ?? null])).toStrictEqual([
    ['model.request_started', null],
    ['model.request_started', null],
    ['model.request_started', null],
    ['model.request_started', null],
    ['task.step_errored', 'overflow_after_compaction'],
    ['task.step_errored', 'overflow_after_compaction'],
  ]);
});

test('it holds the turn with overflow_after_compaction when the request after a rebuild overflows, and says how to get past it', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.request_ended',
    'model.transcript_opened',
    'model.session_summarized',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.request_ended', { error: 'overflow' }],
    ['model.transcript_opened', { reason: 'overflow' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.request_ended', { error: 'overflow' }],
    ['task.step_errored', { reason: 'overflow_after_compaction', nextState: 'waiting' }],
  ]);

  expect(records.at(-1)?.payload['cause']).toStrictEqual(
    expect.stringMatching(
      /^The newest message or tool result is larger than the context window of profile \S+, which is \d+ tokens\. Choose a model with a larger window.*forget the oversized record\.$/u,
    ),
  );

  expect(records.at(-1)?.erasable).toMatchObject({
    status: 'readable',
    fields: {
      message: expect.stringMatching(
        /^the loop step failed: overflow_after_compaction: .*profile \S+, which sets context_window to \d+ tokens.*larger than the model's window.*larger window.*forget/su,
      ),
    },
  });
});

test('it opens a new transcript and sends the turn when you choose another model after the request after a rebuild overflowed', async () => {
  const ctx = await setupTest();

  const first = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
  ]);

  await ctx.sendMessage(first.runner, 'What grows in bed 3?');
  await first.runner.stop();

  const second = await ctx.startRunner([{ kind: 'answer', answer: buildMockLoopAnswer('Kale.') }], {
    model: 'claude-test-2',
  });

  await ctx.sendMessage(second.runner, 'Did that arrive?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.transcript_opened',
    'model.turn_ended',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.transcript_opened', { reason: 'overflow' }],
    ['model.request_started', { purpose: 'turn' }],
    ['task.step_errored', { reason: 'overflow_after_compaction' }],
    ['model.transcript_opened', { reason: 'profile' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
  ]);
});

test('it holds the turn with overflow_after_compaction when an interrupt stops the turn as the request after a rebuild overflows', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
  ]);

  const interrupt = new AbortController();

  const sent = { requests: 0 };

  setFaultPointHandler((id, fault) => {
    if (id === 'loop.request.failed' && fault.id === 'conversation') {
      sent.requests += 1;

      if (sent.requests === 2) {
        interrupt.abort();
      }
    }

    return Promise.resolve();
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'What grows in bed 3?' },
    },
  ]);

  await runNextStep(ctx.context, (input) =>
    started.runner.runStep({ ...input, interrupt: interrupt.signal }),
  );

  const records = await ctx.readKinds(['task.step_errored', 'model.turn_ended']);

  expect(records.map((record) => [record.kind, record.payload['reason'] ?? null])).toStrictEqual([
    ['task.step_errored', 'overflow_after_compaction'],
  ]);
});

test('it sends no request and holds the turn when the next step finds the first request after a rebuild overflowed', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window again' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'Did that arrive?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.transcript_opened',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.transcript_opened', { reason: 'overflow' }],
    ['model.request_started', { purpose: 'turn' }],
    ['task.step_errored', { reason: 'overflow_after_compaction' }],
    ['task.step_errored', { reason: 'overflow_after_compaction' }],
  ]);
});

test("it stores a refused compaction's end with its failure notice in one write, so a failed write leaves neither", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'messages.1: empty' },
    },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  // the store refuses the failure notice, as a host that died before it would leave it unwritten
  await sql`
    CREATE TRIGGER refuse_compaction_failed BEFORE INSERT ON records
    WHEN NEW.kind = 'model.compaction_failed'
    BEGIN SELECT RAISE(ABORT, 'the notice was refused'); END
  `.execute(ctx.context.log.writer.db);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.request_started', 'model.request_ended']);

  expect(
    records.map((record) => [record.kind, record.payload['purpose'] ?? record.payload['error']]),
  ).toStrictEqual([
    ['model.request_started', 'turn'],
    ['model.request_started', 'compaction'],
  ]);
});

test("it sends no threshold compaction again, and sends the turn, when a step that died after the compaction's refusal was stored runs again", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'messages.1: empty' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  setFaultPointHandler((id, fault) => {
    if (id === 'loop.request.before' && fault.id === 'conversation') {
      setFaultPointHandler(null);

      return Promise.reject(new Error('the host stopped'));
    }

    return Promise.resolve();
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendMessage(started.runner, 'And bed 4?');

  ctx.clock.advance(60_000);

  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds([
    'model.request_started',
    'model.compaction_failed',
    'model.turn_ended',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['task.step_errored', {}],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test('it writes a failed compaction at the threshold and sends the turn on the transcript it has', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'the model is busy' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.request_started',
    'model.compaction_failed',
    'model.turn_ended',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.transcript_opened', { reason: 'first' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1, contextSize: 170_020 }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test('it writes a failed compaction when the instruction pushes the request past the frame limit, and sends the turn on the transcript it has', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner(
    [
      {
        kind: 'answer',
        answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
      },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    ],
    { frameLimitBytes: 4000 },
  );

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.compaction_failed',
    'model.turn_ended',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 1 }],
  ]);
});

test('it writes a failed compaction at the threshold when no guest starts for it, and sends the turn on the transcript it has', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  const starts = { count: 0 };

  const started = await ctx.startRunner([], {
    startGuest: () => {
      starts.count += 1;

      return starts.count === 2
        ? Promise.reject(new Error('the sandbox has no room for a guest'))
        : scripted.startGuest();
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.request_ended',
    'model.compaction_failed',
    'model.turn_ended',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.request_ended', { outcome: 'failed', error: 'guest' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test('it ends a compaction whose answer calls a tool with its usage, stores no message of it, and writes a failed compaction', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: {
        ...full,
        stop: 'calls',
        message: {
          ...full.message,
          content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
        },
      },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.message',
    'model.request_ended',
    'model.compaction_failed',
    'tool_called',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end' }],
    ['model.request_started', { purpose: 'compaction' }],
    [
      'model.request_ended',
      { outcome: 'failed', error: 'unknown', usage: { uncachedInputTokens: 300 } },
    ],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end' }],
  ]);
});

test('it writes a failed compaction when the compaction request overflows, and sends the turn on the transcript it has', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the summary input passed the window' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.compaction_failed',
    'model.turn_ended',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished' }],
    ['model.request_started', { purpose: 'compaction' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test("it counts a failed compaction from 1 again on a transcript whose opening wrote a forget's rebuild notice in the same step", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');
  const large = { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } };

  const started = await ctx.startRunner([
    { kind: 'answer', answer: large },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'the model is busy' },
    },
    { kind: 'answer', answer: large },
    { kind: 'answer', answer: large },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overloaded', detail: 'the model is busy' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 6 holds peas.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');
  await ctx.writeForgetInvalidation();
  await ctx.writeTranscriptInvalidations();
  await ctx.writeForgetFinished();
  await ctx.sendMessage(started.runner, 'And bed 5?');
  await ctx.sendMessage(started.runner, 'And bed 6?');

  const records = await ctx.readKinds(['model.session_opened', 'model.compaction_failed']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
    ['model.session_opened', { kind: 'rebuild', reason: 'forget' }],
    ['model.compaction_failed', { trigger: 'threshold', failures: 1 }],
  ]);
});

test('it stores none of the compaction records and ends the step held when a forget finishes while the compaction request is in flight', async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked what grows in bed 3.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  setFaultPointHandler(async (id, fault) => {
    if (id === 'loop.compaction.sent' && fault.id === 'conversation') {
      await ctx.writeForgetFinished();
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.message',
    'model.session_summarized',
    'model.transcript_opened',
    'model.compaction_failed',
    'task.step_errored',
    'task.step_interrupted',
  ]);

  expect(
    records.map((record) => [
      record.kind,
      record.payload['purpose'] ?? null,
      record.payload['isHeld'] ?? null,
    ]),
  ).toStrictEqual([
    ['model.transcript_opened', null, null],
    ['model.request_started', 'turn', null],
    ['model.message', null, null],
    ['model.request_started', 'compaction', null],
    ['task.step_interrupted', null, true],
  ]);
});

test("it sends no request frame and ends the step held when a forget finishes while the request's guest starts", async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  const started = await ctx.startRunner([], {
    startGuest: async () => {
      await ctx.writeForgetFinished();

      return scripted.startGuest();
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.request_started',
    'model.message',
    'task.step_errored',
    'task.step_interrupted',
  ]);

  expect({
    frames: scripted.sent.map((frame) => frame.type),
    records: records.map((record) => [record.kind, record.payload['isHeld'] ?? null]),
  }).toStrictEqual({
    frames: [],
    records: [
      ['model.request_started', null],
      ['task.step_interrupted', true],
    ],
  });
});

test('it retires the sandbox at the abort of a step whose guest never finishes starting, and the next step starts its guest in a new one', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  const guestSandboxes: string[] = [];
  const cleanups: Promise<void>[] = [];

  const started = await ctx.startRunner([], {
    startGuest: (sandbox) => {
      guestSandboxes.push(sandbox.id);

      if (guestSandboxes.length > 1) {
        return scripted.startGuest();
      }

      cleanups.push(started.runner.cleanupSessions({ itemID: 'item-kale' }));

      return new Promise<never>(() => {});
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await Promise.all(cleanups);
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first, second] = guestSandboxes;

  invariant(first !== undefined && second !== undefined, 'two guests started');

  expect({
    destroyedAtClears: ctx.destroyedAtClears,
    isNewSandbox: first !== second,
  }).toStrictEqual({ destroyedAtClears: [[first]], isNewSandbox: true });
});

test('it stops a guest that starts after a session cleanup aborted the step, and ends the step held', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  const stops = { count: 0 };
  const starting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const stopped = Promise.withResolvers<void>();

  const started = await ctx.startRunner([], {
    startGuest: async () => {
      starting.resolve();

      await resume.promise;

      const guest = await scripted.startGuest();

      return {
        ...guest,
        stop: () => {
          stops.count += 1;

          stopped.resolve();

          return Promise.reject(new Error('the sandbox is gone'));
        },
      };
    },
  });

  const sending = ctx.sendMessage(started.runner, 'What grows in bed 3?');

  await starting.promise;

  await started.runner.cleanupSessions({ itemID: 'item-kale' });

  await sending;

  resume.resolve();

  await stopped.promise;

  const records = await ctx.readKinds(['task.step_errored', 'task.step_interrupted']);

  expect({
    stops: stops.count,
    records: records.map((record) => [record.kind, record.payload['isHeld'] ?? null]),
  }).toStrictEqual({ stops: 1, records: [['task.step_interrupted', true]] });
});

test('it removes the sandbox of a guest whose stop fails, and the next turn starts its guest in a new one', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  const guestSandboxes: string[] = [];
  const stops = { count: 0 };

  const started = await ctx.startRunner([], {
    startGuest: async (sandbox) => {
      guestSandboxes.push(sandbox.id);

      const guest = await scripted.startGuest();

      return {
        ...guest,
        stop: () => {
          stops.count += 1;

          return stops.count === 1
            ? Promise.reject(new Error('the sandbox is gone'))
            : guest.stop();
        },
      };
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [first, second] = guestSandboxes;

  invariant(first !== undefined && second !== undefined, 'two guests started');

  expect({ destroyed: ctx.sandboxes.destroyed, isNewSandbox: first !== second }).toStrictEqual({
    destroyed: [first],
    isNewSandbox: true,
  });
});

test("it stops the request's guest and sends no frame when the cut check before the send fails", async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  const keys = ctx.context.log.writer.keys;
  const stops = { count: 0 };

  // the key store's table goes away while the guest starts, so the check's key read fails, and the
  // guest's stop puts it back for the step error's record
  const started = await ctx.startRunner([], {
    startGuest: async () => {
      await keys.schema.alterTable('record_keys').renameTo('record_keys_moved').execute();

      const guest = await scripted.startGuest();

      return {
        ...guest,
        stop: async () => {
          stops.count += 1;

          await keys.schema.alterTable('record_keys_moved').renameTo('record_keys').execute();
          await guest.stop();
        },
      };
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect({
    stops: stops.count,
    frames: scripted.sent.map((frame) => frame.type),
    kinds: records.map((record) => record.kind),
  }).toStrictEqual({
    stops: 1,
    frames: [],
    kinds: ['model.request_started', 'task.step_errored'],
  });
});

test("it opens with the reason forget after a forget's finish removes a compaction opening's key, and that opening holds the summary", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('You asked what grows in bed 3, and it holds kale.'),
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 5 holds beans.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');
  await ctx.writeTranscriptInvalidations();
  await ctx.writeForgetFinished();
  await ctx.sendMessage(started.runner, 'And bed 5?');

  const openings = await ctx.readKinds(['model.transcript_opened']);
  const [summary] = await ctx.readKinds(['model.session_summarized']);

  expect({
    reasons: openings.map((record) => [
      record.payload['reason'],
      record.payload['summary'],
      record.erasable.status,
    ]),
    summary: summary?.erasable.status,
    isSent: JSON.stringify(openings.at(2)?.erasable).includes(
      'You asked what grows in bed 3, and it holds kale.',
    ),
  }).toStrictEqual({
    reasons: [
      ['first', null, 'shredded'],
      ['compaction', summary?.sequence, 'shredded'],
      ['forget', summary?.sequence, 'readable'],
    ],
    summary: 'readable',
    isSent: true,
  });
});

test("it opens with no summary after a forget's session cleanup of the thread removes the summary's key", async () => {
  const ctx = await setupTest();

  const full = buildMockLoopAnswer('Bed 3 holds kale.');

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { ...full, usage: { ...full.usage, uncachedInputTokens: 170_000 } },
    },
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('You asked what grows in bed 3, and it holds kale.'),
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 5 holds beans.') },
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  await ctx.sendMessage(started.runner, 'And bed 4?');
  await started.runner.cleanupSessions({ itemID: 'item-kale' });
  await ctx.writeTranscriptInvalidations();
  await ctx.writeForgetFinished();
  await ctx.sendMessage(started.runner, 'And bed 5?');

  const openings = await ctx.readKinds(['model.transcript_opened']);
  const [summary] = await ctx.readKinds(['model.session_summarized']);

  expect({
    summary: summary?.erasable.status,
    opening: openings.at(-1)?.payload['summary'],
    isSent: JSON.stringify(openings.at(-1)?.erasable).includes('You asked what grows in bed 3'),
  }).toStrictEqual({ summary: 'shredded', opening: null, isSent: false });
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
  }).toStrictEqual({ queries: 1, openings: 1, isForgottenSeen: false });
});

test("it names the profile's image limit when the model API refuses an input that holds images", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      {
        kind: 'answer',
        answer: { type: 'failed', error: 'invalid_request', detail: 'too many images' },
      },
    ],
    { images: { count: 20, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'A plan for bed 3.', [new Uint8Array(6).fill(1)]);

  const [errored] = await ctx.readKinds(['task.step_errored']);

  expect(errored?.payload['cause']).toBe(
    "The model API refused this input, so nixie will not send it again. The input held 1 image, and this model's profile lets one request carry 20 images and 1,000,000 bytes of them. When the model takes fewer, lower the profile's images limit.",
  );
});

test('it names no image limit when the model API refuses an input whose images an images record left out', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'messages.3: empty' },
    },
  ]);

  await ctx.sendImages(started.runner, 'A plan for bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);
  const [message] = await ctx.readKinds(['model.message']);

  invariant(input !== undefined, 'the step stored no input');

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: modelInputAddedCodec.encode(
        modelInputAddedCodec.parse({
          model: input.payload['model'],
          profile: input.payload['profile'],
          source: 'images',
          from: (message?.sequence ?? 0) + 1,
        }),
      ),
      erasable: {
        messages: [],
        markers: [
          {
            record: input.sequence,
            place: 0,
            text: '<dropped-image id="a1b2c3d4e5f6" n="1"/>',
          },
        ],
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [errored] = await ctx.readKinds(['task.step_errored']);

  expect(errored?.payload['cause']).toBe(
    'The model API refused this input, so nixie will not send it again.',
  );
});

test("it keeps the model API's reason for a refused input in the request's end alone, and the step error names the request", async () => {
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

  const [request] = await ctx.readKinds(['model.request_started']);
  const records = await ctx.readKinds(['model.request_ended', 'task.step_errored']);

  expect(
    records.map((record) => ({
      kind: record.kind,
      payload: record.payload,
      erasable: record.erasable,
    })),
  ).toMatchObject([
    {
      kind: 'model.request_ended',
      erasable: { fields: { detail: 'messages.1: the bed 3 seed order is empty' } },
    },
    {
      kind: 'task.step_errored',
      payload: {
        reason: 'invalid_request',
        cause: 'The model API refused this input, so nixie will not send it again.',
      },
      erasable: {
        status: 'readable',
        fields: {
          message: `the loop step failed: invalid_request: the model API refused request ${request?.sequence}`,
        },
      },
    },
  ]);
});

test("it keeps a failed request's detail, which can quote the transcript, out of the step error and its log", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'failed',
        error: 'server_error',
        detail: 'could not read: What grows in bed 3?',
      },
    },
  ]);

  const errored = await ctx.sendMessage(started.runner, 'What grows in bed 3?');
  const [request] = await ctx.readKinds(['model.request_started']);
  const notices = await ctx.readKinds(['task.step_errored']);

  invariant(errored?.error instanceof ModelAPIError, 'the step threw a model API error');

  const detail = `the model API failed request ${request?.sequence} with server_error`;

  expect({
    detail: errored.error.detail,
    message: errored.error.message,
    kinds: notices.map((record) => record.kind),
    isQuoted: JSON.stringify(notices.map((record) => [record.payload, record.erasable])).includes(
      'could not read',
    ),
  }).toStrictEqual({
    detail,
    message: `the conversation turn failed: the model API refused the call with server_error: ${detail}`,
    kinds: ['task.step_errored'],
    isQuoted: false,
  });
});

test("it sends no request and fails with the refused input's step error when a step that died after the refusal was stored runs again", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'messages.1: empty' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  setFaultPointHandler((id, fault) => {
    if (id === 'loop.request.failed' && fault.id === 'conversation') {
      setFaultPointHandler(null);

      return Promise.reject(new Error('the host stopped'));
    }

    return Promise.resolve();
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  ctx.clock.advance(60_000);

  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload['reason'] ?? null])).toStrictEqual([
    ['model.request_started', null],
    ['task.step_errored', null],
    ['task.step_errored', 'invalid_request'],
  ]);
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

test("it sends the images an approved call returned with the call's outcome, each with one marker", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('The photo shows bed 3.') },
  ]);

  const photo = new Uint8Array(6).fill(7);

  ctx.approval.isPending = true;
  ctx.approval.images = [photo];

  await ctx.sendMessage(started.runner, 'Did the photo arrive?');

  const sent = started.scripted.sent.at(0);

  const images =
    sent?.type === 'request'
      ? sent.input.messages.flatMap((message) =>
          message.role === 'user' ? message.content.filter((block) => block.type === 'image') : [],
        )
      : [];

  expect({
    images,
    markers: JSON.stringify(sent).match(/<tool-image id=/gu)?.length,
  }).toStrictEqual({
    images: [{ type: 'image', mediaType: 'image/png', data: photo.toBase64() }],
    markers: 1,
  });
});

test("it drops every approved call's reply it holds, with its images, when a forget cleans the sessions", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('The photo shows bed 3.') },
  ]);

  ctx.approval.isPending = true;
  ctx.approval.images = [new Uint8Array(6).fill(7)];

  await ctx.sendMessage(started.runner, 'Did the photo arrive?');

  const heldBefore = ctx.readHeldReplies().length;

  await ctx.writeForgetFinished();
  await started.runner.cleanupSessions({ recordSequence: 1 });

  expect({ heldBefore, held: ctx.readHeldReplies() }).toStrictEqual({ heldBefore: 1, held: [] });
});

test("it drops an approved call's reply that the running step keeps while a forget cleans the sessions", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('The photo shows bed 3.') },
  ]);

  const cleanups: Promise<void>[] = [];

  ctx.approval.isPending = true;
  ctx.approval.images = [new Uint8Array(6).fill(7)];

  ctx.insideGuard.run = async () => {
    ctx.insideGuard.run = () => Promise.resolve();

    cleanups.push(started.runner.cleanupSessions({ itemID: 'item-kale' }));

    // the cleanup reads the held sandbox before it waits for the step, a macrotask later
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  };

  await ctx.sendMessage(started.runner, 'Did the photo arrive?');
  await Promise.all(cleanups);

  expect(ctx.readHeldReplies()).toStrictEqual([]);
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

test('it removes the keys before an opening a kill left unsent in a step that sends no request', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([], {
    startGuest: () => Promise.reject(new Error('the sandbox has no room for a guest')),
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  ctx.clock.advance(300_000);

  await ctx.runNextStep(started.runner);

  ctx.clock.advance(300_000);

  await ctx.runNextStep(started.runner);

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

  ctx.clock.advance(300_000);

  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds(['model.input_added', 'task.step_errored']);

  expect(
    records.map((record) => [
      record.kind,
      record.payload['reason'] ?? null,
      record.erasable.status,
    ]),
  ).toStrictEqual([
    ['model.input_added', null, 'shredded'],
    ['task.step_errored', 'guest', 'readable'],
    ['task.step_errored', 'guest', 'readable'],
    ['task.step_errored', 'guest', 'readable'],
    ['task.step_errored', 'requests_unanswered', 'readable'],
  ]);
});

test("it takes unread messages up to the profile's image limit, and leaves the rest for the next step", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('The first plan fits the bed.') }],
    { images: { bytes: 1_000_000, count: 1 } },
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

  const [input] = await ctx.readKinds(['model.input_added']);

  const sent = JSON.stringify(started.scripted.sent.at(0));

  expect({
    read: input?.payload['read'],
    hasFirst: sent.includes('The first plan.'),
    hasSecond: sent.includes('The second plan.'),
  }).toStrictEqual({ read: [expect.any(Number)], hasFirst: true, hasSecond: false });
});

test('it stores each image of a message as a block with its digest and size, keeps its bytes as an attachment, and sends them in base64', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Both plans fit the bed.') },
  ]);

  const first = new Uint8Array(6).fill(1);
  const second = new Uint8Array(6).fill(2);

  await ctx.sendImages(started.runner, 'Two plans for bed 3.', [first, second]);

  const [input] = await ctx.readKinds(['model.input_added']);

  invariant(input !== undefined, 'the step stored no input');

  const sent = started.scripted.sent.at(0);

  const attachments = await ctx.readAttachments(input.sequence);

  const firstMarker = expect.stringMatching(/^<dropped-image id="[^"]+" n="1"\/>$/u);
  const secondMarker = expect.stringMatching(/^<dropped-image id="[^"]+" n="2"\/>$/u);

  expect({
    stored: input.erasable,
    attachments,
    sent: sent?.type === 'request' ? sent.input.messages.at(-1) : null,
  }).toStrictEqual({
    stored: {
      status: 'readable',
      fields: {
        ownerSequence: expect.any(Number),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: expect.stringContaining('Two plans for bed 3.') },
              { type: 'text', text: firstMarker },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: createHash('sha256').update(first).digest('hex'),
                bytes: 6,
              },
              { type: 'text', text: secondMarker },
              {
                type: 'image',
                mediaType: 'image/png',
                sha256: createHash('sha256').update(second).digest('hex'),
                bytes: 6,
              },
            ],
          },
        ],
        markers: [
          { place: 0, text: firstMarker },
          { place: 1, text: secondMarker },
        ],
      },
    },
    attachments: { status: 'readable', attachments: [first, second] },
    sent: {
      role: 'user',
      content: [
        { type: 'text', text: expect.stringContaining('Two plans for bed 3.') },
        { type: 'text', text: firstMarker },
        { type: 'image', mediaType: 'image/png', data: first.toBase64() },
        { type: 'text', text: secondMarker },
        { type: 'image', mediaType: 'image/png', data: second.toBase64() },
      ],
    },
  });
});

test('it sends a request that carries exactly the image limit and writes no images record', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    ],
    { images: { count: 2, bytes: 16 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);
  await ctx.sendImages(started.runner, 'Bed 4.', [new Uint8Array(6).fill(2)]);

  const inputs = await ctx.readKinds(['model.input_added']);

  const sent = JSON.stringify(started.scripted.sent.at(-1));

  expect({
    sources: inputs.map((record) => record.payload['source']),
    images: sent.match(/"type":"image"/gu)?.length,
  }).toStrictEqual({ sources: ['inbox', 'inbox'], images: 2 });
});

test('it refuses a message whose images alone pass the limit with a final step error that waits for you, and sends nothing', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Two plans for bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.input_added',
    'model.request_started',
    'task.step_errored',
  ]);

  const [message] = await ctx.readKinds(['owner_message']);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    [
      'task.step_errored',
      {
        reason: 'images_over_limit',
        nextState: 'waiting',
        cause: expect.stringContaining('Send fewer or smaller images.'),
        refused: [message?.sequence],
      },
    ],
  ]);
});

test('it answers the next message, with the markers and none of the images of an earlier message whose images alone pass the limit', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Two plans for bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds([
    'model.input_added',
    'model.request_started',
    'task.step_errored',
  ]);

  const sent = JSON.stringify(started.scripted.sent.at(0));

  expect({
    records: records.map((record) => [record.kind, record.payload['reason'] ?? null]),
    hasBoth: sent.includes('Two plans for bed 3.') && sent.includes('What grows in bed 3?'),
    markers: sent.match(/<dropped-image id=\\"[^\\]+\\" n=\\"\d\\"\/>/gu)?.length,
    hasNotice: sent.includes('This message held 2 images'),
    images: sent.match(/"type":"image"/gu)?.length ?? 0,
  }).toStrictEqual({
    records: [
      ['task.step_errored', 'images_over_limit'],
      ['model.input_added', null],
      ['model.request_started', null],
    ],
    hasBoth: true,
    markers: 2,
    hasNotice: true,
    images: 0,
  });
});

test('it sends the image of a later message that fits in the same request as an earlier message that passed the limit, with none of its images', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Two plans for bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  const fits = new Uint8Array(6).fill(3);

  await ctx.sendImages(started.runner, 'One plan for bed 3.', [fits]);

  const errors = await ctx.readKinds(['task.step_errored']);

  const images = started.scripted.sent.flatMap((frame) =>
    frame.type === 'request'
      ? frame.input.messages.flatMap((message) =>
          message.role === 'user' ? message.content.filter((block) => block.type === 'image') : [],
        )
      : [],
  );

  expect({
    errors: errors.map((record) => record.payload['reason']),
    requests: started.scripted.sent.filter((frame) => frame.type === 'request').length,
    images,
  }).toStrictEqual({
    errors: ['images_over_limit'],
    requests: 1,
    images: [{ type: 'image', mediaType: 'image/png', data: fits.toBase64() }],
  });
});

test.each([
  {
    place: 'first',
    messages: [
      { text: 'Two plans for bed 3.', images: 2 },
      { text: 'Bed 4 is empty.', images: 0 },
    ],
    sentImages: 0,
  },
  {
    place: 'in the middle',
    messages: [
      { text: 'A photo of bed 2.', images: 1 },
      { text: 'Two plans for bed 3.', images: 2 },
      { text: 'Bed 4 is empty.', images: 0 },
    ],
    sentImages: 1,
  },
  {
    place: 'last',
    messages: [
      { text: 'A photo of bed 2.', images: 1 },
      { text: 'Two plans for bed 3.', images: 2 },
    ],
    sentImages: 1,
  },
])(
  'it refuses an unread message whose images alone pass the limit $place in the batch once, and sends it next with a notice and none of its images',
  async (row) => {
    const ctx = await setupTest();

    const started = await ctx.startRunner(
      [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
      { images: { count: 1, bytes: 1_000_000 } },
    );

    await writeInboxRecords(
      ctx.context,
      row.messages.map((message) => ({
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        payload: {
          images: Array.from({ length: message.images }, () => ({ mediaType: 'image/png' })),
        },
        erasable: { text: message.text },
        attachments: Array.from({ length: message.images }, () => new Uint8Array(6).fill(1)),
      })),
    );

    await ctx.runNextStep(started.runner);
    await ctx.sendMessage(started.runner, 'What grows in bed 3?');

    const errors = await ctx.readKinds(['task.step_errored']);

    const sent = started.scripted.sent.filter((frame) => frame.type === 'request');
    const text = JSON.stringify(sent);

    expect({
      errors: errors.map((record) => record.payload['reason']),
      requests: sent.length,
      hasEveryMessage: [...row.messages, { text: 'What grows in bed 3?' }].every((message) =>
        text.includes(message.text),
      ),
      hasNotice: text.includes('This message held 2 images'),
      images: text.match(/"type":"image"/gu)?.length ?? 0,
    }).toStrictEqual({
      errors: ['images_over_limit'],
      requests: 1,
      hasEveryMessage: true,
      hasNotice: true,
      images: row.sentImages,
    });
  },
);

test('it sends nothing, stores no request and waits for you when the frame passes the bytes the guest reads in one frame', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { frameLimitBytes: 2000 },
  );

  await ctx.sendMessage(started.runner, 'What grows in bed 3? '.repeat(200));

  const records = await ctx.readKinds(['task.step_errored', 'model.request_started']);

  const errored = records.at(-1);

  expect({
    requests: started.scripted.sent.length,
    kinds: records.map((record) => record.kind),
    payload: errored?.payload,
  }).toStrictEqual({
    requests: 0,
    kinds: ['task.step_errored'],
    payload: {
      taskID: 'conversation',
      stepKey: 'conversation:1',
      reason: 'frame_over_limit',
      nextState: 'waiting',
      errors: 1,
      errorLimit: 3,
      claimableAt: expect.any(Number),
      cause: expect.stringMatching(
        /^This request holds \d+ bytes, more than the 2000 bytes the guest reads in one frame, so nixie sent nothing\.$/u,
      ),
    },
  });
});

test('it opens no image of a backlog of messages whose images pass the limit before it refuses them', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  await writeInboxRecords(
    ctx.context,
    ['Plans for bed 2.', 'Plans for bed 3.', 'Plans for bed 4.'].map((text) => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }, { mediaType: 'image/png' }] },
      erasable: { text },
      attachments: [new Uint8Array(6).fill(1), new Uint8Array(6).fill(2)],
    })),
  );

  const decrypt = spyOn(crypto.subtle, 'decrypt');

  onTestFinished(() => {
    decrypt.mockRestore();
  });

  await ctx.runNextStep(started.runner);

  // an attachment's sealed bytes name its position after the key's ID, and an erasable's do not
  const opened = decrypt.mock.calls.filter(([algorithm]) => {
    const parsed = z.object({ additionalData: z.instanceof(Uint8Array) }).safeParse(algorithm);

    return parsed.success && /#\d+$/u.test(new TextDecoder().decode(parsed.data.additionalData));
  });

  const errors = await ctx.readKinds(['task.step_errored']);

  expect({
    errors: errors.map((record) => record.payload['reason']),
    opened: opened.length,
  }).toStrictEqual({ errors: ['images_over_limit'], opened: 0 });
});

test('it refuses a message whose images alone pass the limit that arrives after a refusal, and then sends both with their markers and notices', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Neither plan came through.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Two plans for bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  await ctx.sendImages(started.runner, 'Two plans for bed 4.', [
    new Uint8Array(6).fill(3),
    new Uint8Array(6).fill(4),
  ]);

  await ctx.sendMessage(started.runner, 'Did either plan arrive?');

  const errors = await ctx.readKinds(['task.step_errored']);

  const sent = started.scripted.sent.filter((frame) => frame.type === 'request');
  const text = JSON.stringify(sent);

  expect({
    errors: errors.map((record) => record.payload['reason']),
    requests: sent.length,
    notices: text.match(/This message held 2 images/gu)?.length ?? 0,
    images: text.match(/"type":"image"/gu)?.length ?? 0,
  }).toStrictEqual({
    errors: ['images_over_limit', 'images_over_limit'],
    requests: 1,
    notices: 2,
    images: 0,
  });
});

test("it refuses an approved call's result whose images alone pass the limit once, though the call settles inside the step that refuses it, and sends it next with its markers and none of its images", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('The photos did not come through.') }],
    { images: { count: 1, bytes: 1_000_000 } },
  );

  ctx.approval.isPending = true;
  ctx.approval.images = [new Uint8Array(6).fill(7), new Uint8Array(6).fill(8)];

  await ctx.sendMessage(started.runner, 'Did the photos arrive?');
  await ctx.sendMessage(started.runner, 'And now?');

  const errors = await ctx.readKinds(['task.step_errored']);

  const sent = started.scripted.sent.filter((frame) => frame.type === 'request');
  const text = JSON.stringify(sent);

  expect({
    errors: errors.map((record) => record.payload['reason']),
    requests: sent.length,
    markers: text.match(/<tool-image id=/gu)?.length ?? 0,
    hasNotice: text.includes('This message held 2 images'),
    images: text.match(/"type":"image"/gu)?.length ?? 0,
  }).toStrictEqual({
    errors: ['images_over_limit'],
    requests: 1,
    markers: 2,
    hasNotice: true,
    images: 0,
  });
});

test('it leaves the oldest images out with an images record and its notice once the input passes the count, and sends the one marker each image had', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    ],
    { images: { count: 2, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  const third = new Uint8Array(6).fill(3);

  await ctx.sendImages(started.runner, 'Bed 4.', [third]);

  const records = await ctx.readKinds(['model.input_added', 'model.request_started']);

  const [firstInput, , secondInput] = records;

  invariant(firstInput !== undefined && secondInput !== undefined, 'the step stored no input');
  invariant(firstInput.erasable.status === 'readable', 'the first input has no key');

  const sent = started.scripted.sent.at(-1);

  // the erasable fields as JSON, which the matchers read
  const markers: unknown = records.at(-3)?.erasable;
  const notice: unknown = records.at(-2)?.erasable;

  // the marker the first message's record shows before each of its images
  const [firstMarker, secondMarker] = inputAddedFieldsSchema
    .parse(firstInput.erasable.fields)
    .messages.flatMap((message) => message.content)
    .flatMap((block) =>
      block.type === 'text' && block.text.startsWith('<dropped-image') ? [block.text] : [],
    );

  invariant(
    firstMarker !== undefined && secondMarker !== undefined,
    'the message shows no markers',
  );

  const freshMarker = expect.stringMatching(/^<dropped-image id="[^"]+" n="1"\/>$/u);

  expect({
    records: records.map((record) => [
      record.kind,
      record.payload['source'] ?? null,
      record.payload['from'] ?? null,
    ]),
    markers,
    notice,
    sent: sent?.type === 'request' ? sent.input.messages.slice(-4) : null,
  }).toStrictEqual({
    records: [
      ['model.input_added', 'inbox', null],
      ['model.request_started', null, null],
      ['model.input_added', 'inbox', null],
      ['model.input_added', 'images', secondInput.sequence],
      ['model.input_added', 'notice', null],
      ['model.request_started', null, null],
    ],
    markers: {
      status: 'readable',
      fields: {
        messages: [],
        markers: [
          { record: firstInput.sequence, place: 0, text: firstMarker },
          { record: firstInput.sequence, place: 1, text: secondMarker },
        ],
      },
    },
    notice: {
      status: 'readable',
      fields: {
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: expect.stringMatching(
                  /^<system-message type="images"[^>]*>\n.*left out 2 older images\./u,
                ),
              },
            ],
          },
        ],
      },
    },
    sent: [
      {
        role: 'user',
        content: [
          { type: 'text', text: expect.stringContaining('Bed 3.') },
          { type: 'text', text: firstMarker },
          { type: 'text', text: secondMarker },
        ],
      },
      expect.objectContaining({ role: 'assistant' }),
      {
        role: 'user',
        content: [
          { type: 'text', text: expect.stringContaining('Bed 4.') },
          { type: 'text', text: freshMarker },
          { type: 'image', mediaType: 'image/png', data: third.toBase64() },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'text', text: expect.stringContaining('left out 2 older images') }],
      },
    ],
  });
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

test("it gives the guest's failure in the step error's message", async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([], {
    startGuest: () => Promise.reject(new Error('the sandbox has no room for a guest')),
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['task.step_errored']);

  expect(records.at(-1)?.erasable).toMatchObject({
    status: 'readable',
    fields: {
      message: 'the loop step failed: guest: no guest started: the sandbox has no room for a guest',
    },
  });
});

test('it says the guest ran out of memory when the sandbox killed it during the request', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([{ kind: 'close' }]);

  ctx.sandboxes.setMemoryKills(2);

  const started = await ctx.startRunner([], {
    startGuest: async () => {
      const guest = await scripted.startGuest();

      return {
        ...guest,
        send: async (frame) => {
          ctx.sandboxes.setMemoryKills(3);

          await guest.send(frame);
        },
      };
    },
  });

  await ctx.sendMessage(started.runner, 'What grows in bed 3?');

  const records = await ctx.readKinds(['task.step_errored']);

  expect(records.at(-1)?.erasable).toMatchObject({
    status: 'readable',
    fields: {
      message: 'the loop step failed: guest: the guest ran out of memory in its 1024 MiB sandbox',
    },
  });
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

test('it keeps every marker of the earlier images record in a later one, word for word, and adds its own', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 5 holds beans.') },
    ],
    { images: { count: 2, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  await ctx.sendImages(started.runner, 'Bed 4.', [new Uint8Array(6).fill(3)]);

  await ctx.sendImages(started.runner, 'Bed 5.', [
    new Uint8Array(6).fill(4),
    new Uint8Array(6).fill(5),
  ]);

  const records = await ctx.readKinds(['model.input_added']);

  const inboxes = records.filter((record) => record.payload['source'] === 'inbox');
  const cuts = records.filter((record) => record.payload['source'] === 'images');

  const [earlier, later] = cuts.map((record) =>
    record.erasable.status === 'readable' ? record.erasable.fields['markers'] : null,
  );

  const laterMarkers = z.array(z.unknown()).parse(later);

  expect({
    from: cuts.map((record) => record.payload['from']),
    kept: laterMarkers.slice(0, -1),
    added: laterMarkers.at(-1),
  }).toStrictEqual({
    from: [inboxes[1]?.sequence, inboxes[2]?.sequence],
    kept: z.array(z.unknown()).parse(earlier),
    added: {
      record: inboxes[1]?.sequence,
      place: 0,
      text: expect.stringMatching(/^<dropped-image id="[^"]+" n="1"\/>$/u),
    },
  });
});

test('it sends the input before an images record again byte for byte at the start of the next request', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 5 is empty.') },
    ],
    { images: { count: 2, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  await ctx.sendImages(started.runner, 'Bed 4.', [new Uint8Array(6).fill(3)]);
  await ctx.sendMessage(started.runner, 'What about bed 5?');

  const [, cut, next] = started.scripted.sent.flatMap((frame) =>
    frame.type === 'request' ? [frame.input.messages] : [],
  );

  const cutText = JSON.stringify(cut);

  expect({
    hasMarker: cutText.includes('<dropped-image'),
    prefix: JSON.stringify(next?.slice(0, cut?.length ?? 0)),
  }).toStrictEqual({ hasMarker: true, prefix: cutText });
});

test('it stores neither the images record nor its notice and ends the step held when a forget finishes before they are written', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [{ kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') }],
    { images: { count: 2, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [
    new Uint8Array(6).fill(1),
    new Uint8Array(6).fill(2),
  ]);

  setFaultPointHandler(async (id, fault) => {
    if (id === 'loop.images.before' && fault.id === 'conversation') {
      await ctx.writeForgetFinished();
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.sendImages(started.runner, 'Bed 4.', [new Uint8Array(6).fill(3)]);

  const records = await ctx.readKinds([
    'model.input_added',
    'model.request_started',
    'task.step_interrupted',
  ]);

  expect(
    records.map((record) => [
      record.kind,
      record.payload['source'] ?? null,
      record.payload['isHeld'] ?? null,
    ]),
  ).toStrictEqual([
    ['model.input_added', 'inbox', null],
    ['model.request_started', null, null],
    ['model.input_added', 'inbox', null],
    ['task.step_interrupted', null, true],
  ]);
});

test('it sends nothing and throws a step error that waits for you when an images record cuts an image it holds no marker for', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);
  const [message] = await ctx.readKinds(['model.message']);

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: modelInputAddedCodec.encode(
        modelInputAddedCodec.parse({
          model: input?.payload['model'],
          profile: input?.payload['profile'],
          source: 'images',
          from: (message?.sequence ?? 0) + 1,
        }),
      ),
      erasable: { messages: [], markers: [] },
    },
  ]);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect(records.map((record) => [record.kind, record.payload['reason'] ?? null])).toStrictEqual([
    ['model.request_started', null],
    ['task.step_errored', 'no_marker'],
  ]);
});

test('it reads no bytes of an image that an images record left out', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);

  invariant(input?.erasable.status === 'readable', 'the step stored no readable input');

  const [copy] = await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: input.payload,
      erasable: input.erasable.fields,
    },
  ]);

  const copied = copy?.sequence ?? 0;

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: modelInputAddedCodec.encode(
        modelInputAddedCodec.parse({
          model: input.payload['model'],
          profile: input.payload['profile'],
          source: 'images',
          from: copied + 1,
        }),
      ),
      erasable: {
        messages: [],
        markers: [
          { record: input.sequence, place: 0, text: '<dropped-image id="a1b2c3d4e5f6" n="1"/>' },
          { record: copied, place: 0, text: '<dropped-image id="f6e5d4c3b2a1" n="1"/>' },
        ],
      },
    },
  ]);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['model.request_started', 'task.step_errored']);

  expect(records.map((record) => record.kind)).toStrictEqual([
    'model.request_started',
    'model.request_started',
  ]);
});

test('it decides a new images record from the sizes its records hold, and reads no bytes of an image it leaves out', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner(
    [
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
      { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
    ],
    { images: { count: 2, bytes: 1_000_000 } },
  );

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);

  invariant(input?.erasable.status === 'readable', 'the step stored no readable input');

  // a copy of the input's image blocks with no bytes, which the new images record leaves out
  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: input.payload,
      erasable: input.erasable.fields,
    },
  ]);

  await ctx.sendImages(started.runner, 'Bed 4.', [
    new Uint8Array(6).fill(2),
    new Uint8Array(6).fill(3),
  ]);

  const records = await ctx.readKinds([
    'model.input_added',
    'model.request_started',
    'task.step_errored',
  ]);

  expect(records.map((record) => [record.kind, record.payload['source'] ?? null])).toStrictEqual([
    ['model.input_added', 'inbox'],
    ['model.request_started', null],
    ['model.input_added', 'inbox'],
    ['model.input_added', 'inbox'],
    ['model.input_added', 'images'],
    ['model.input_added', 'notice'],
    ['model.request_started', null],
  ]);
});

test('it throws a step error, and holds no step, when a readable record names an image whose bytes are missing', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);

  invariant(input?.erasable.status === 'readable', 'the step stored no readable input');

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: input.payload,
      erasable: input.erasable.fields,
    },
  ]);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const records = await ctx.readKinds(['task.step_errored', 'task.step_interrupted']);

  expect(records.map((record) => record.kind)).toStrictEqual(['task.step_errored']);
});

test('it sends nothing, and names only the record and place, when an image differs from the digest its block holds', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 4 holds leeks.') },
  ]);

  await ctx.sendImages(started.runner, 'Bed 3.', [new Uint8Array(6).fill(1)]);

  const [input] = await ctx.readKinds(['model.input_added']);

  invariant(input?.erasable.status === 'readable', 'the step stored no readable input');

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.input_added',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: input.payload,
      erasable: input.erasable.fields,
      attachments: [new Uint8Array(6).fill(2)],
    },
  ]);

  const inputs = await ctx.readKinds(['model.input_added']);

  const copy = inputs.at(-1);

  await ctx.sendMessage(started.runner, 'And bed 4?');

  const [errored] = await ctx.readKinds(['task.step_errored']);

  const message =
    errored?.erasable.status === 'readable' ? errored.erasable.fields['message'] : null;

  const digest = createHash('sha256').update(new Uint8Array(6).fill(1)).digest('hex');

  expect({
    requests: started.scripted.sent.length,
    message,
    isDigestNamed: JSON.stringify(errored).includes(digest),
  }).toStrictEqual({
    requests: 1,
    message: expect.stringContaining(
      `the image at place 0 of record ${String(copy?.sequence)} differs from its block`,
    ),
    isDigestNamed: false,
  });
});
