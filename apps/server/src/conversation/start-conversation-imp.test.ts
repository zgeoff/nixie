import { expect, onTestFinished, test } from 'bun:test';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { createPlanLoginsHolder, modelsConfigSchema, resolveRoleProfile } from '@heynixie/models';
import { buildStubModelMeter, buildTrippedGatewayStatus } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { startConversationRunner } from '@heynixie/sessions/runner';
import {
  buildStubMemory,
  buildStubToolEndpoint,
  runNextStep,
  startTestSessionHost,
} from '@heynixie/sessions/test-utils';
import { buildTurnStop, spendHoldSource, spendProjections } from '@heynixie/spend';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { createConversationTask, holdSources } from '@heynixie/tasks/task';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  return {
    startNixie: async (extraConfig: readonly string[] = []) => {
      const nixie = await startInProcessNixie({ extraConfig });

      return nixie;
    },

    startRetriedStart: async () => {
      holdSources.set([spendHoldSource]);

      onTestFinished(() => {
        holdSources.set([]);
      });

      const clock = createFakeClock({ startMs: Date.parse('2026-11-13T09:00:00.000Z') });

      const models = modelsConfigSchema.parse({
        profiles: {
          plan: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.test',
            credential: 'deployment:anthropic',
            auth_header: 'x-api-key',
            model: 'claude-test-1',
            effort: 'low',
          },
        },
        roles: { conversation: 'plan', task: 'plan' },
      });

      const credentials = await createTestCredentials({
        model_credentials: { anthropic: 'not-a-real-key' },
      });

      const host = await startTestSessionHost({ clock, projections: spendProjections });

      const sandboxes = buildStubSandboxes();
      const tools = buildStubToolEndpoint();

      const memory = buildStubMemory({
        pinned: [],
        pinnedUse: { items: 0, tokens: 0, budget: 2000 },
      });

      const gateway = buildStubModelMeter();

      const stop = buildTurnStop({
        gateway,
        log: host.context.log,
        clock,
        zone: 'UTC',
        limits: { dayTurns: 1000, dayTurnCap: 2000, monthTurns: 20_000 },
        definitions: host.context.definitions,
        planLogins: createPlanLoginsHolder(),
      });

      return {
        ...host,
        sandboxes,
        gateway,
        stop,
        startRunner: () =>
          startConversationRunner({
            context: host.context,
            profile: {
              profile: resolveRoleProfile(models, 'conversation'),
              credential: buildMockCredentialRef(),
            },
            store: credentials.store,
            sandboxes: sandboxes.adapter,
            tools: tools.endpoint,
            toolNames: [],
            image: 'conversation',
            limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
            command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
            getDefinitions: () => ({
              persona: 'You are nixie.',
              prompts: {},
              personaHash: 'sha256:persona-test',
              policyHash: 'sha256:policy-test',
            }),
            memorySettings: { ownerName: 'the owner' },
            messaging: {
              directory: [],
              unlisted: [],
              hopLimit: 20,
              ownerName: 'the owner',
              agentName: null,
            },
            memory: () => memory,
            clearFetchPauses: () => {},
            log: () => {},
            spend: stop,
          }),
      };
    },
  };
}

test('it tells a new session how many moments were kept this week, and who kept them', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);
  const task = await api.client.conversation.read({ thread: 'queue-check' });

  const [first] = task.records;

  invariant(first);

  await api.client.memory.keepMoment({
    clientActionID: crypto.randomUUID(),
    thread: 'queue-check',
    firstSequence: first.sequence,
    lastSequence: first.sequence,
    title: 'The first queue check',
  });

  ctx.guest.addReplies({ text: 'Good morning.' });

  await sendClientMessage(api.client, { text: 'Morning.' }, 'Good morning.');

  const [turn] = ctx.guest.turns;

  invariant(turn);

  expect(turn.input[0]?.text).toMatch(
    /<system-message type="status"[^>]*>\n(?:- [^\n]*\n)*- Moments kept this week: 1 \(1 by your human\)\. 1 is waiting for a reflection\.\n- Memory index: 0 items\n- Memory index tokens: 0 of 3000\n<\/system-message/u,
  );
});

test('it creates the conversation sandbox from the conversation image of the needed images', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Hello.' });

  await sendClientMessage(api.client, { text: 'Hi.' }, 'Hello.');

  const sandboxes = await ctx.guest.adapter.list('conversation');

  expect(sandboxes.map((sandbox) => [sandbox.spec.kind, sandbox.spec.image])).toStrictEqual([
    ['conversation', 'nixie-conversation-cccccccccccc'],
  ]);
});

test('it tells a new session, unprompted, that the model credential expires within the warning time', async () => {
  const expiresAt = new Date(Date.now() + 2 * 86_400_000).toISOString();

  const base = setupTest();

  const ctx = await base.startNixie([`model_credential: { expires_at: "${expiresAt}" }`]);
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Hello.' });

  await sendClientMessage(api.client, { text: 'Hi.' }, 'Hello.');

  const [turn] = ctx.guest.turns;

  invariant(turn);

  expect(turn.input[0]?.text).toInclude('- The model credential: expiring on');
});

test('it tells a new session nothing of a model credential that expires after the warning time', async () => {
  const expiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();

  const base = setupTest();

  const ctx = await base.startNixie([`model_credential: { expires_at: "${expiresAt}" }`]);
  const api = await createTestClient(ctx);

  ctx.guest.addReplies({ text: 'Hello.' });

  await sendClientMessage(api.client, { text: 'Hi.' }, 'Hello.');

  const [turn] = ctx.guest.turns;

  invariant(turn);

  expect(turn.input[0]?.text).not.toInclude('The model credential');
});

test('it holds a step on a route whose stop the spend module wrote, and runs no turn', async () => {
  const base = setupTest();

  const ctx = await base.startRetriedStart();

  await createConversationTask(ctx.context);

  ctx.gateway.readStatus.mockResolvedValue({ kind: 'ok', value: buildTrippedGatewayStatus() });

  await ctx.stop.holdOnRefusal({
    taskID: 'another-task',
    route: 'plan',
    sandboxName: 'sandbox-a',
    startedAtMs: 0,
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'The gauge reads 3.2 m.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  const runner = await ctx.startRunner();

  ctx.defer(() => runner.stop());

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'What does the tide gauge read?' },
    },
  ]);

  await runNextStep(ctx.context, runner.runStep);

  expect(ctx.sandboxes.turns).toStrictEqual([]);
});
