import { expect, test } from 'bun:test';
import { modelRoles, resolveRoleProfile } from '@heynixie/models';
import { buildTestModelsConfig } from './build-test-models-config';

test('it runs the conversation, task and checker roles on a loop profile at the model URL, and the call role on an agent-sdk profile', () => {
  const config = buildTestModelsConfig({ modelURL: 'http://127.0.0.1:4100' });

  expect(
    modelRoles.map((role) => {
      const profile = resolveRoleProfile(config, role);

      return [role, profile.harness, profile.baseURL];
    }),
  ).toStrictEqual([
    ['conversation', 'loop', 'http://127.0.0.1:4100'],
    ['task', 'loop', 'http://127.0.0.1:4100'],
    ['checker', 'loop', 'http://127.0.0.1:4100'],
    ['call', 'agent-sdk', 'http://127.0.0.1:4100'],
  ]);
});

test('it sets the loop profile context window that the options give', () => {
  expect(
    buildTestModelsConfig({ modelURL: 'http://127.0.0.1:4100', contextTokens: 100_000 }),
  ).toMatchObject({ profiles: { 'chat-loop': { contextWindow: 100_000 } } });
});

test('it builds a conversation role on one agent-sdk profile at the model URL, with no context window, when the options name that harness', () => {
  expect(
    buildTestModelsConfig({ modelURL: 'http://127.0.0.1:4100', harness: 'agent-sdk' }),
  ).toStrictEqual({
    profiles: {
      'chat-direct': {
        id: 'chat-direct',
        harness: 'agent-sdk',
        baseURL: 'http://127.0.0.1:4100',
        credential: 'deployment:anthropic',
        authHeader: 'x-api-key',
        model: 'claude-test-1',
        effort: 'low',
        outsideClaude: null,
        providerPin: null,
        contextTokens: null,
        cacheTTL: '5m',
        prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    selectable: [],
    limits: {
      taskRun: { default: {}, max: {} },
      day: { turns: 1000, turnCap: 2000 },
      month: { turns: 20_000 },
      unansweredRequests: 3,
    },
  });
});

test('it sets the agent-sdk profile context window that the options give', () => {
  expect(
    buildTestModelsConfig({
      modelURL: 'http://127.0.0.1:4100',
      contextTokens: 100_000,
      harness: 'agent-sdk',
    }),
  ).toMatchObject({ profiles: { 'chat-direct': { contextTokens: 100_000 } } });
});
