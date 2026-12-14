import { onTestFinished } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { modelsConfigSchema } from '@heynixie/models';
import { startLoopGuest } from '@heynixie/sessions/runner';
import type { ConversationRunner, ConversationRunnerOptions } from '@heynixie/sessions/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { createConversationTask } from '@heynixie/tasks/task';
import type { ScriptedModel } from '@heynixie/testing';
import { startScriptedModel } from '@heynixie/testing';
import type { ConversationOptions } from '../conversation/start-conversation';
import { startConversation } from '../conversation/start-conversation';
import type { TestServer } from './start-test-server';

export interface TestConversation {
  readonly runner: ConversationRunner;

  readonly model: ScriptedModel;
}

export interface TestConversationOptions {
  readonly context: TasksContext;
  readonly readTurnNote?: ConversationRunnerOptions['readTurnNote'];

  readonly toolNames?: readonly string[];

  readonly memory?: ConversationOptions['memory'];
}

export async function startTestConversation(
  server: TestServer,
  options: TestConversationOptions,
): Promise<TestConversation> {
  const model = startScriptedModel();

  onTestFinished(() => model.stop());

  await createConversationTask(options.context);

  const runner = await startConversation({
    context: options.context,
    models: modelsConfigSchema.parse({
      profiles: {
        'chat-direct': {
          api: 'anthropic-messages',
          tool_search: false,
          base_url: model.url,
          credential: 'deployment:anthropic',
          context_window: 200_000,
          model: 'claude-test-1',
          effort: 'low',
          prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
        },
      },
      roles: { conversation: 'chat-direct' },
    }),
    credentials: await createTestCredentials({
      model_credentials: { anthropic: 'not-a-real-key' },
    }),
    memorySettings: { ownerName: 'the owner' },
    messaging: {
      directory: [],
      unlisted: [],
      hopLimit: 20,
      ownerName: 'the owner',
      agentName: null,
    },
    sandboxes: server.sandboxes,
    tools: server.endpoint,
    toolNames: options.toolNames ?? [],
    images: { loop: 'loop' },
    getDefinitions: () => ({
      persona: 'You are nixie.',
      prompts: {},
      personaHash: 'sha256:persona-test',
      policyHash: 'sha256:policy-test',
    }),
    ...(options.readTurnNote === undefined ? {} : { readTurnNote: options.readTurnNote }),

    memory:
      options.memory ??
      (() => ({
        readPinnedCore: () => Promise.resolve([]),
        readPinnedCoreUse: () => Promise.resolve({ items: 0, tokens: 0, budget: 2000 }),
        readIndex: () => Promise.resolve({ text: '', items: 0, tokens: 0, budget: 0 }),
        readTurnMemory: () => Promise.resolve({ kind: 'none' }),
        readShortIDs: () => Promise.resolve(new Map()),
      })),
    loop: { startGuest: startLoopGuest, unansweredLimit: 3, expireAfterMs: 86_400_000 },
    log: () => {},
    clearFetchPauses: () => {},
  });

  server.defer(() => runner.stop());

  return { runner, model };
}
