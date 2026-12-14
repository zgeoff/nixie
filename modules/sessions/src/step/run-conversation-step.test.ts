import { expect, mock, test } from 'bun:test';
import { startTestActions } from '@heynixie/actions/test-utils';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import type { RecordKind } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { createConversationTask } from '@heynixie/tasks/task';
import {
  seedDefinitionTask,
  seedOpenDefinitionRun,
  writeTestTaskMessage,
} from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';
import { startLoopGuest } from '../loop/start-loop-guest';
import type { ConversationRunnerOptions } from '../session/start-conversation-runner';
import { startConversationRunner } from '../session/start-conversation-runner';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { buildStubTurnStop } from '../test-utils/build-stub-turn-stop';
import { runNextStep } from '../test-utils/run-next-step';
import type { ConversationMemory } from '../types';
import type { StepCaptureInput, StepCapturePort } from '../utils/open-step-capture';

test('it records the error and keeps no turn when the memory rejects', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  ctx.readTurnMemory.mockRejectedValue(new Error('the trigger index is gone'));

  const runner = await ctx.startRunner();

  await ctx.sendMessage(runner, 'Where is the bike pump?');

  const errored = await ctx.readKinds('task.step_errored');
  const ended = await ctx.readKinds('model.turn_ended');

  expect(errored).toMatchObject([
    {
      payload: { errors: 1 },
      erasable: { fields: { message: expect.stringContaining('the trigger index is gone') } },
    },
  ]);

  expect(ended).toStrictEqual([]);
});

type Runner = Awaited<ReturnType<typeof startConversationRunner>>;

async function setupTest() {
  const tasks = await startTestActions();

  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const tools = buildStubToolEndpoint();
  const profile = buildMockLoopProfile();

  const readTurnMemory = mock<ConversationMemory['readTurnMemory']>(() =>
    Promise.resolve({ kind: 'none' }),
  );

  const opened: StepCaptureInput[] = [];
  const closed: number[] = [];

  const port: StepCapturePort = {
    openCapture: (input) => {
      opened.push(input);

      return Promise.resolve({
        baseURL: `${input.profile.baseURL}/~in.test-tag`,
        close: (step) => {
          closed.push(step.callFrames);

          return Promise.resolve();
        },
      });
    },
  };

  return {
    ...tasks,
    sandboxes,
    readTurnMemory,
    profile,
    opened,
    closed,
    port,
    startRunner: (
      summaryTokens = 2000,
      readSkillCatalog: () => Promise<string | null> = () => Promise.resolve(null),
      turnInputs?: StepCapturePort,
      overrides: Partial<ConversationRunnerOptions> = {},
    ) =>
      startConversationRunner({
        loop: { startGuest: startLoopGuest, unansweredLimit: 3, expireAfterMs: 86_400_000 },
        context: tasks.context,
        profile: { profile, credential: buildMockCredentialRef() },
        store: credentials.store,
        sandboxes: sandboxes.adapter,
        tools: tools.endpoint,
        toolNames: ['notes_read'],
        image: 'loop',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '/opt/nixie/loop/src/main.ts'], env: {} },
        getDefinitions: () => ({
          persona: 'You are nixie.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memory: () => ({
          readPinnedCore: () => Promise.resolve([]),
          readPinnedCoreUse: () => Promise.resolve({ items: 0, tokens: 0, budget: 2000 }),
          readIndex: () => Promise.resolve({ text: '', items: 0, tokens: 0, budget: 0 }),
          readTurnMemory: (ask) => readTurnMemory(ask),
          readShortIDs: () => Promise.resolve(new Map()),
        }),
        compaction: { summaryTokens },
        memorySettings: { ownerName: 'the owner' },
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'the owner',
          agentName: null,
        },
        readSkillCatalog,
        log: () => {},
        clearFetchPauses: () => {},
        ...(turnInputs === undefined ? {} : { turnInputs }),
        ...overrides,
      }),
    writeMessage: (text: string) =>
      writeInboxRecords(tasks.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          erasable: { text },
        },
      ]),
    runNextStep: (runner: Runner) => runNextStep(tasks.context, runner.runStep),
    sendMessage: async (runner: Runner, text: string) => {
      const definitions = { snapshotHash: 'sha256:test' };

      await writeInboxRecords(tasks.context, [
        { kind: 'owner_message', definitions, thread: 'conversation', erasable: { text } },
      ]);

      await runNextStep(tasks.context, runner.runStep);
    },
    readKinds: async (kind: RecordKind) => {
      const entries = await readRecords(tasks.context.log, { afterSequence: 0, kinds: [kind] });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it opens one capture for a conversation step and gives the turn the capture base URL', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner(2000, undefined, ctx.port);

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  const turn = ctx.sandboxes.turns.at(-1);

  expect(ctx.opened).toStrictEqual([
    expect.objectContaining({
      step: { taskID: 'conversation', stepRunID: expect.stringMatching(/@\d+$/u) },
      role: 'conversation',
      profile: expect.objectContaining({ id: ctx.profile.id, baseURL: ctx.profile.baseURL }),
    }),
  ]);

  expect(turn?.profile.baseURL).toBe(`${ctx.profile.baseURL}/~in.test-tag`);
});

test('it closes the capture at the step end with the count of call frames', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner(2000, undefined, ctx.port);

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  expect(ctx.closed).toStrictEqual([1]);
});

test('it runs the step on the profile base URL when the log fails to open a capture', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner(2000, undefined, {
    openCapture: () => Promise.reject(new Error('a fault in the log')),
  });

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  const turn = ctx.sandboxes.turns.at(-1);

  expect(turn?.profile.baseURL).toBe(ctx.profile.baseURL);
});

test('it fails a step on a plan profile whose login is not active, with no capture and no turn', async () => {
  const ctx = await setupTest();

  const spend = buildStubTurnStop();

  const planProfile = buildMockLoopProfile({
    id: 'loop-plan',
    api: 'openai-responses',
    planLogin: true,
  });

  spend.planLogins.write({
    state: 'read',
    routes: { 'loop-plan': { status: 'needs_login', accountID: 'acct-test-1', planType: 'plus' } },
  });

  await createConversationTask(ctx.context);

  const scripted = buildScriptedLoopGuest([]);

  const runner = await ctx.startRunner(2000, undefined, ctx.port, {
    profile: { profile: planProfile, credential: buildMockCredentialRef() },
    spend,
    loop: { startGuest: scripted.startGuest, unansweredLimit: 3, expireAfterMs: 86_400_000 },
  });

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  const errored = await ctx.readKinds('task.step_errored');

  expect(errored).toMatchObject([{ payload: { reason: 'model_auth.chatgpt_login' } }]);
  expect([ctx.opened, scripted.sent]).toStrictEqual([[], []]);
});

test('it asks the stop to hold the task on the route of its profile before its turn', async () => {
  const ctx = await setupTest();

  const asked: string[][] = [];

  const spend = buildStubTurnStop({
    holdOnRoute: (taskID, profileID) => {
      asked.push([taskID, profileID]);

      return Promise.resolve(false);
    },
  });

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner(2000, undefined, undefined, { spend });

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  expect(asked).toStrictEqual([['conversation', ctx.profile.id]]);
});

test('it counts no step error for a step that the stop says the gateway refused on its route', async () => {
  const ctx = await setupTest();

  const asked: { taskID: string; route: string }[] = [];

  const spend = buildStubTurnStop({
    holdOnRefusal: (step) => {
      asked.push({ taskID: step.taskID, route: step.route });

      return Promise.resolve(true);
    },
  });

  await createConversationTask(ctx.context);

  ctx.readTurnMemory.mockRejectedValue(new Error('the model API refused the request'));

  const runner = await ctx.startRunner(2000, undefined, undefined, { spend });

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  const errored = await ctx.readKinds('task.step_errored');

  expect([asked, errored]).toStrictEqual([[{ taskID: 'conversation', route: ctx.profile.id }], []]);
});

test('it sends the account and plan of an active login in the turn profile of a plan profile', async () => {
  const ctx = await setupTest();

  const spend = buildStubTurnStop();

  const planProfile = buildMockLoopProfile({
    id: 'loop-plan',
    api: 'openai-responses',
    planLogin: true,
  });

  spend.planLogins.write({
    state: 'read',
    routes: { 'loop-plan': { status: 'active', accountID: 'acct-test-1', planType: 'plus' } },
  });

  await createConversationTask(ctx.context);

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('The gauge reads 2 m.') },
  ]);

  const runner = await ctx.startRunner(2000, undefined, undefined, {
    profile: { profile: planProfile, credential: buildMockCredentialRef() },
    spend,
    loop: { startGuest: scripted.startGuest, unansweredLimit: 3, expireAfterMs: 86_400_000 },
  });

  await ctx.sendMessage(runner, 'What does the tide gauge read?');

  expect(scripted.sent).toStrictEqual([
    expect.objectContaining({
      type: 'request',
      profile: expect.objectContaining({
        credential: { kind: 'chatgpt_plan', accountID: 'acct-test-1', planType: 'plus' },
      }),
    }),
  ]);
});

test('it names the sender of a one-off task report once the task run ended and the definition left force', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner();

  const definition = { definitionID: 'book-the-dentist', definitionHash: 'hash-dentist' };
  const version = { name: 'Book the dentist', brief: 'Book the dentist.' };

  const taskID = await seedDefinitionTask(ctx, { ...definition, version });
  const claim = await seedOpenDefinitionRun(ctx.context, { taskID, ...definition });

  const conversation = {
    taskID: 'conversation',
    name: 'Conversation',
    brief: 'Talks with the owner.',
    wakeable: true,
    speaker: 'conversation' as const,
  };

  const sent = await writeTestTaskMessage(
    ctx.context,
    { directory: [conversation], hopLimit: 20 },
    {
      from: taskID,
      to: 'conversation',
      kind: 'report',
      body: 'Booked the dentist for Tuesday.',
      replyTo: null,
      wake: true,
    },
  );

  invariant(sent.status === 'sent', 'the report was sent');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  await seedDefinitionTask(ctx, {
    definitionID: 'book-the-dentist',
    definitionHash: null,
    version,
  });

  await ctx.runNextStep(runner);

  const texts = ctx.sandboxes.turns.flatMap((turn) => turn.input.map((message) => message.text));

  expect(texts.join('\n')).toInclude(
    `from="nixie (task: Book the dentist (${taskID}))" kind="report"`,
  );
});
