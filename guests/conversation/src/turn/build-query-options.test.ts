import { expect, onTestFinished, test } from 'bun:test';
import { buildMockSummarizeFrame, buildMockTurnFrame } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import { buildQueryOptions } from './build-query-options';

test('it reads a bearer credential placeholder from ANTHROPIC_AUTH_TOKEN', () => {
  const options = buildQueryOptions(
    buildMockTurnFrame({
      profile: {
        model: 'glm-5.3',
        baseURL: 'https://gateway.example/anthropic',
        effort: 'high',
        authHeader: 'bearer',
      },
    }),
    {
      env: { HOME: '/home/guest', ANTHROPIC_AUTH_TOKEN: 'imp-placeholder', ANTHROPIC_API_KEY: 'x' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    },
  );

  invariant(options.env);

  expect(options.env).toContainEntries([
    ['ANTHROPIC_AUTH_TOKEN', 'imp-placeholder'],
    ['ANTHROPIC_BASE_URL', 'https://gateway.example/anthropic'],
    ['ANTHROPIC_MODEL', 'glm-5.3'],
    ['CLAUDE_CODE_EFFORT_LEVEL', 'high'],
  ]);

  expect(options.env).not.toContainKey('ANTHROPIC_API_KEY');
});

test('it asks the model for the summarized thinking display', () => {
  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
    toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
  });

  expect(options.thinking).toStrictEqual({ type: 'adaptive', display: 'summarized' });
});

test.each([
  ['a limit of 40 calls', 40, { maxTurns: 40 }],
  ['no limit', null, {}],
])(
  "it caps a turn's model calls at %s and streams each call's events",
  (_case, modelCalls, cap) => {
    const options = buildQueryOptions(
      buildMockTurnFrame({ profile: { authHeader: 'x-api-key' }, limits: { modelCalls } }),
      {
        env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
        toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
      },
    );

    expect({
      maxTurns: options.maxTurns,
      includePartialMessages: options.includePartialMessages,
    }).toStrictEqual({ maxTurns: undefined, ...cap, includePartialMessages: true });
  },
);

test('it passes the broker proxy settings on by name and nothing else from the guest env', () => {
  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: {
      HOME: '/home/guest',
      ANTHROPIC_API_KEY: 'imp-placeholder',
      HTTPS_PROXY: 'http://127.0.0.1:3128',
      NO_PROXY: '127.0.0.1,localhost',
      SSL_CERT_FILE: '/etc/imp/ca.pem',
      NODE_EXTRA_CA_CERTS: '/etc/imp/ca.pem',
      NODE_USE_ENV_PROXY: '1',
      UNRELATED: 'kept out',
    },
    toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
  });

  invariant(options.env);

  expect(options.env).toContainEntries([
    ['HTTPS_PROXY', 'http://127.0.0.1:3128'],
    ['NO_PROXY', '127.0.0.1,localhost'],
    ['SSL_CERT_FILE', '/etc/imp/ca.pem'],
    ['NODE_EXTRA_CA_CERTS', '/etc/imp/ca.pem'],
    ['NODE_USE_ENV_PROXY', '1'],
  ]);

  expect(options.env).not.toContainKey('UNRELATED');
});

test('it turns off every CLI compaction, the automatic one and the manual one', () => {
  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
    toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
  });

  expect(options.settings).toMatchObject({
    autoCompactEnabled: false,
    precomputeCompactionEnabled: false,
    idleCompaction: false,
  });

  expect(options.env).toContainEntry(['DISABLE_COMPACT', '1']);
});

test('it sets the CLI tool-output limit to 12,000 tokens and turns its large output files off', () => {
  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: {
      HOME: '/home/guest',
      ANTHROPIC_API_KEY: 'imp-placeholder',
      MAX_MCP_OUTPUT_TOKENS: '90000',
      ENABLE_MCP_LARGE_OUTPUT_FILES: '1',
    },
    toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
  });

  expect(options.env).toContainEntries([
    ['MAX_MCP_OUTPUT_TOKENS', '12000'],
    ['ENABLE_MCP_LARGE_OUTPUT_FILES', '0'],
  ]);
});

test.each([['5m'], ['1h']] as const)(
  'it passes a %s profile cache lifetime as the CLI promptCacheTtl setting',
  (cacheTTL) => {
    const options = buildQueryOptions(buildMockTurnFrame({ profile: { cacheTTL } }), {
      env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    });

    expect(options.settings).toContainEntry(['promptCacheTtl', cacheTTL]);
  },
);

test('it resumes at the boundary on a fork of the session', () => {
  const options = buildQueryOptions(
    buildMockTurnFrame({
      profile: { authHeader: 'x-api-key' },
      resume: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
    }),
    {
      env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    },
  );

  expect(options).toMatchObject({
    resume: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    resumeSessionAt: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
    forkSession: true,
  });
});

test('it gives a summary no tools and one model call, on a fork of the session at its point', () => {
  const options = buildQueryOptions(
    buildMockSummarizeFrame({
      profile: { authHeader: 'x-api-key' },
      resume: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
    }),
    { env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' }, toolServer: null },
  );

  expect(options).toMatchObject({
    tools: [],
    allowedTools: [],
    maxTurns: 1,
    mcpServers: {},
    resume: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    resumeSessionAt: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
    forkSession: true,
    settings: { autoCompactEnabled: false },
  });
});

test('it gives a summary no prompt dispatch, no SDK skills and no bundled skills', () => {
  const options = buildQueryOptions(
    buildMockSummarizeFrame({
      profile: { authHeader: 'x-api-key' },
      resume: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
    }),
    { env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' }, toolServer: null },
  );

  expect(options).toMatchObject({
    skills: [],
    verbatimPrompts: true,
    settingSources: [],
    settings: { disableBundledSkills: true },
  });
});

test('it refuses a guest env with no placeholder for the profile auth header', () => {
  expect(() =>
    buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
      env: { HOME: '/home/guest', ANTHROPIC_AUTH_TOKEN: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    }),
  ).toThrowWithMessage(Error, /no placeholder credential in ANTHROPIC_API_KEY/u);
});

test('it refuses a guest env with no HOME', () => {
  expect(() =>
    buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
      env: { ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    }),
  ).toThrowWithMessage(Error, /needs HOME/u);
});

test.each([
  ['a wait of 900,000 ms', 900_000, { timeout: 900_000 }],
  ['no wait', null, {}],
])('it sets the tool server entry for %s', (_case, toolCallWaitMs, timeout) => {
  const options = buildQueryOptions(
    buildMockTurnFrame({ profile: { authHeader: 'x-api-key' }, limits: { toolCallWaitMs } }),
    {
      env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp', alwaysLoad: true },
    },
  );

  expect(options.mcpServers).toStrictEqual({
    nixie: { type: 'http', url: 'http://127.0.0.1:8901/mcp', alwaysLoad: true, ...timeout },
  });
});

test('it leaves the tool server entry as it is for a summarize frame', () => {
  const options = buildQueryOptions(
    buildMockSummarizeFrame({ profile: { authHeader: 'x-api-key' } }),
    {
      env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    },
  );

  expect(options.mcpServers).toStrictEqual({
    nixie: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
  });
});

test('it gives the CLI the rewriter URL and exempts loopback from both proxy variables', () => {
  const options = buildQueryOptions(
    buildMockTurnFrame({
      profile: { baseURL: 'https://gateway.example/anthropic', authHeader: 'x-api-key' },
    }),
    {
      env: {
        HOME: '/home/guest',
        ANTHROPIC_API_KEY: 'imp-placeholder',
        HTTPS_PROXY: 'http://proxy.example:3128',
        NO_PROXY: 'broker.example',
      },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
      rewriterURL: 'http://127.0.0.1:41873',
    },
  );

  invariant(options.env);

  expect(options.env).toContainEntries([
    ['ANTHROPIC_BASE_URL', 'http://127.0.0.1:41873'],
    ['NO_PROXY', 'broker.example,127.0.0.1'],
    ['no_proxy', '127.0.0.1'],
  ]);
});

test('it leaves the proxy variables and the base URL of a profile with no rewriter as they are', () => {
  const options = buildQueryOptions(
    buildMockTurnFrame({
      profile: { baseURL: 'https://gateway.example/anthropic', authHeader: 'x-api-key' },
    }),
    {
      env: {
        HOME: '/home/guest',
        ANTHROPIC_API_KEY: 'imp-placeholder',
        NO_PROXY: 'broker.example',
      },
      toolServer: { type: 'http', url: 'http://127.0.0.1:8901/mcp' },
    },
  );

  invariant(options.env);

  expect(options.env).toContainEntries([
    ['ANTHROPIC_BASE_URL', 'https://gateway.example/anthropic'],
    ['NO_PROXY', 'broker.example'],
  ]);

  expect(options.env).not.toContainKey('no_proxy');
});

test('it passes the CLI path that the build defined to the SDK', () => {
  Reflect.set(globalThis, 'NIXIE_CLI_PATH', '/app/claude');

  onTestFinished(() => Reflect.deleteProperty(globalThis, 'NIXIE_CLI_PATH'));

  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
    toolServer: null,
  });

  expect(options.pathToClaudeCodeExecutable).toBe('/app/claude');
});

test('it names no CLI path when the guest runs from source', () => {
  const options = buildQueryOptions(buildMockTurnFrame({ profile: { authHeader: 'x-api-key' } }), {
    env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' },
    toolServer: null,
  });

  expect(options).not.toContainKey('pathToClaudeCodeExecutable');
});

test.each([
  [
    'a Claude profile with a tool server',
    null,
    { type: 'http' as const, url: 'http://127.0.0.1:8901/mcp' },
    ['ToolSearch'],
  ],
  ['a Claude profile with no tool server', null, null, []],
  [
    'a profile outside Claude with a tool server',
    { providerPin: null },
    { type: 'http' as const, url: 'http://127.0.0.1:8901/mcp' },
    ['ToolSearch'],
  ],
])('it gives %s the built-in tools %j', (_case, requestRewrite, toolServer, tools) => {
  const options = buildQueryOptions(
    buildMockTurnFrame({ profile: { authHeader: 'x-api-key', requestRewrite } }),
    { env: { HOME: '/home/guest', ANTHROPIC_API_KEY: 'imp-placeholder' }, toolServer },
  );

  expect(options.tools).toStrictEqual(tools);
});
