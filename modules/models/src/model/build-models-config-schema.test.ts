import { expect, test } from 'bun:test';
import { harnessCapabilities } from '@heynixie/wire/guest';
import { harnesses } from './bind-harness';
import { buildModelsConfigSchema } from './build-models-config-schema';

function setupTest(capabilities = harnessCapabilities) {
  return {
    schema: buildModelsConfigSchema(harnesses, { capabilities }),
  };
}

test.each(['conversation', 'task'] as const)(
  'it refuses the %s role on a profile whose harness lacks images',
  (role) => {
    const ctx = setupTest({
      ...harnessCapabilities,
      'agent-sdk': new Set(harnessCapabilities['agent-sdk']).difference(new Set(['images'])),
    });

    const result = ctx.schema.safeParse({
      profiles: {
        'chat-direct': {
          harness: 'agent-sdk',
          auth_header: 'x-api-key',
          effort: 'medium',
          base_url: 'https://models.example.test',
          credential: 'deployment:openai',
          model: 'claude-test-1',
        },
      },
      roles: { conversation: 'chat-direct' },
    });

    expect(result.error?.issues).toPartiallyContain({
      path: ['roles', role],
      message: `the ${role} role runs on the profile chat-direct, whose agent-sdk harness lacks images`,
    });
  },
);

test.each([
  {
    name: 'names no harness',
    profile: {},
    message: 'the profile chat-direct names no harness; add harness: agent-sdk or harness: loop',
  },
  {
    name: 'names a harness outside the table',
    profile: { harness: 'gemini' },
    message:
      'the profile chat-direct names the harness gemini, which nixie does not run; use harness: agent-sdk or harness: loop',
  },
])('it lists every harness in the table when a profile $name', (row) => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        ...row.profile,
        base_url: 'https://models.example.test',
        credential: 'deployment:anthropic',
        model: 'claude-test-1',
      },
    },
    roles: { conversation: 'chat-direct' },
  });

  expect(result.error?.issues).toStrictEqual([
    expect.objectContaining({ path: ['profiles', 'chat-direct', 'harness'], message: row.message }),
  ]);
});

test('it loads a profile outside Claude on the conversation role', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      router: {
        harness: 'agent-sdk',
        base_url: 'https://gateway.example/anthropic',
        credential: 'deployment:gateway',
        auth_header: 'bearer',
        model: 'glm-5.3',
        outside_claude: true,
        effort: 'low',
        prices: { input: 1, cache_write: 1.25, cache_write_1h: 2, cached_input: 0.1, output: 4 },
      },
    },
    roles: { conversation: 'router' },
  });

  expect(result.success).toBe(true);
});

test.each([
  [
    'roles.worker',
    { roles: { conversation: 'chat-direct', worker: 'chat-direct' } },
    ['roles', 'worker'],
  ],
  [
    'limits.workerRun',
    { roles: { conversation: 'chat-direct' }, limits: { workerRun: { minutes: 10 } } },
    ['limits', 'workerRun'],
  ],
])('it refuses %s, saying that nixie has no workers and to remove the key', (_key, keys, path) => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-1',
        effort: 'medium',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    ...keys,
  });

  expect(result.error?.issues).toStrictEqual([
    expect.objectContaining({
      path,
      message: 'nixie has no workers, and a started task does their job, so remove this key',
    }),
  ]);
});

test('it accepts a call role that names a profile of a harness that fits a call', () => {
  const ctx = setupTest();

  const profile = {
    harness: 'agent-sdk',
    base_url: 'https://api.anthropic.com',
    credential: 'deployment:anthropic',
    auth_header: 'x-api-key',
    model: 'claude-test-1',
    effort: 'medium',
    prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
  };

  const result = ctx.schema.safeParse({
    profiles: { 'chat-direct': profile, 'call-fast': { ...profile, model: 'claude-test-2' } },
    roles: { conversation: 'chat-direct', call: 'call-fast' },
  });

  expect(result.data?.roles).toStrictEqual({ conversation: 'chat-direct', call: 'call-fast' });
});

test('it loads a loop profile on the conversation and task roles in a test build', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-loop': {
        harness: 'loop',
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:claude',
        model: 'claude-test-1',
        effort: 'high',
        context_window: 200_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'call-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-2',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: {
      conversation: 'chat-loop',
      task: 'chat-loop',
      call: 'call-direct',
    },
  });

  expect(result.data?.roles).toStrictEqual({
    conversation: 'chat-loop',
    task: 'chat-loop',
    call: 'call-direct',
  });
});

test('it accepts a selectable model on a loop profile in a test build', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-2',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'task-loop': {
        harness: 'loop',
        api: 'openai-responses',
        base_url: 'https://api.openai.example.test',
        credential: 'deployment:openai',
        model: 'gpt-test-1',
        effort: 'medium',
        context_window: 400_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct' },
    selectable: { second: { profile: 'task-loop', description: 'Another family' } },
  });

  expect(result.data?.selectable).toStrictEqual([
    { name: 'second', profile: 'task-loop', description: 'Another family', isAsked: false },
  ]);
});

test('it refuses only the call role on a loop profile that every role falls back to, and says why and which harness to set', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-loop': {
        harness: 'loop',
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:claude',
        model: 'claude-test-1',
        effort: 'high',
        context_window: 200_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-loop' },
  });

  expect(result.error?.issues).toStrictEqual([
    expect.objectContaining({
      path: ['roles', 'call'],
      message:
        'the call role runs on the profile chat-loop, whose loop harness serves no call role, because a call answers and hangs up at the end of each task step, and a turn on it spans steps; set roles.call to a profile with harness: agent-sdk',
    }),
  ]);
});

test('it refuses the call role that names a loop profile, and says which harness to set', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-2',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'call-loop': {
        harness: 'loop',
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:claude',
        model: 'claude-test-1',
        effort: 'low',
        context_window: 200_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct', call: 'call-loop' },
  });

  expect(result.error?.issues).toStrictEqual([
    expect.objectContaining({
      path: ['roles', 'call'],
      message:
        'the call role runs on the profile call-loop, whose loop harness serves no call role, because a call answers and hangs up at the end of each task step, and a turn on it spans steps; set roles.call to a profile with harness: agent-sdk',
    }),
  ]);
});

test('it loads the task role on a loop profile', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-2',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'task-loop': {
        harness: 'loop',
        api: 'openai-responses',
        base_url: 'https://api.openai.example.test',
        credential: 'deployment:openai',
        model: 'gpt-test-1',
        effort: 'low',
        context_window: 400_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct', task: 'task-loop' },
  });

  expect(result.data?.roles).toStrictEqual({
    conversation: 'chat-direct',
    task: 'task-loop',
  });
});

test('it loads the conversation and task roles and a selectable model on loop profiles, with the call role on agent-sdk', () => {
  const ctx = setupTest();

  const result = ctx.schema.safeParse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-2',
        effort: 'low',
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'task-loop': {
        harness: 'loop',
        api: 'openai-responses',
        base_url: 'https://api.openai.example.test',
        credential: 'deployment:openai',
        model: 'gpt-test-1',
        effort: 'medium',
        context_window: 400_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
      'chat-loop': {
        harness: 'loop',
        api: 'anthropic-messages',
        base_url: 'https://api.anthropic.com',
        credential: 'deployment:claude',
        model: 'claude-test-1',
        effort: 'high',
        context_window: 200_000,
        prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
      },
    },
    roles: {
      conversation: 'chat-loop',
      task: 'task-loop',
      call: 'chat-direct',
    },
    selectable: { second: { profile: 'task-loop', description: 'Another family' } },
  });

  expect(result.data?.roles).toStrictEqual({
    conversation: 'chat-loop',
    task: 'task-loop',
    call: 'chat-direct',
  });
});
