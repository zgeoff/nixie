import { expect, test } from 'bun:test';
import type { Run } from '@heynixie/core';
import { formatIndex } from '@heynixie/core';
import { makeListen } from './make-listen.ts';
import type { FakeTurn } from './test-utils/build-fake-claude-code.ts';
import { buildFakeClaudeCode } from './test-utils/build-fake-claude-code.ts';
import { buildFakeExecute } from './test-utils/build-fake-execute.ts';

function setupTest(turn: FakeTurn, runs: Run[]) {
  const claude = buildFakeClaudeCode(turn);

  const fake = buildFakeExecute(
    [
      { feature: 'notebook', summary: 'Find and save notes', operations: ['search', 'save'] },
      { feature: 'reminders', summary: 'Schedule a reminder', operations: ['set'] },
    ],
    runs,
  );

  const listen = makeListen(claude.query, {
    workDir: '/tmp/fake-harness-home',
    oauthToken: 'fake-plan-token',
    path: '/usr/bin',
  });

  return { claude, fake, listen };
}

test('it gives the model execute as its only tool and records Haiku 5.5 as the model', async () => {
  const ctx = setupTest({ programs: ['return await api.describe("notebook")'] }, [
    { kind: 'done', steps: [], result: { operations: [] } },
  ]);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Remind me about the orchard note.');

  expect(record).toStrictEqual({
    model: 'claude-haiku-5-5',
    tools: ['mcp__nixie__execute'],
    calls: [
      {
        code: 'return await api.describe("notebook")',
        run: { kind: 'done', steps: [], result: { operations: [] } },
      },
    ],
    reply: 'Reminder set.',
    outcome: 'replied',
    reason: '',
    evidence: {
      requestedModel: 'claude-haiku-5-5',
      initModel: 'claude-haiku-5-5',
      apiKeySource: 'none',
      visibleTools: ['mcp__nixie__execute'],
      mcpServers: [{ name: 'nixie', status: 'connected' }],
      skills: [],
      plugins: [],
      toolUses: ['mcp__nixie__execute'],
      responseModels: ['claude-haiku-5-5'],
      usageModels: ['claude-haiku-5-5'],
      denied: [],
    },
  });
});

test('it lists execute over MCP with the capability index as its description and always loaded', async () => {
  const ctx = setupTest({ programs: [] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.ask('What can you do?');

  expect(ctx.claude.seen.listedTools).toStrictEqual([
    expect.objectContaining({
      name: 'execute',
      description: formatIndex(ctx.fake.execute.index),
      inputSchema: expect.objectContaining({
        type: 'object',
        properties: { code: { type: 'string' } },
        required: ['code'],
      }),
      _meta: expect.objectContaining({ 'anthropic/alwaysLoad': true }),
    }),
  ]);
});

test('it starts Claude Code with no built-in tools, settings files or inherited environment', async () => {
  const ctx = setupTest({ programs: [] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.ask('Hello.');

  expect(ctx.claude.seen.options[0]).toMatchObject({
    allowedTools: ['mcp__nixie__execute'],
    cwd: '/tmp/fake-harness-home',
    disallowedTools: expect.arrayContaining([
      'Bash',
      'Read',
      'ToolSearch',
      'WebFetch',
      'Agent',
      'Skill',
    ]),
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: 'fake-plan-token',
      CLAUDE_CONFIG_DIR: '/tmp/fake-harness-home',
      CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_TOOL_SEARCH: 'false',
      HOME: '/tmp/fake-harness-home',
      PATH: '/usr/bin',
    },
    maxTurns: 8,
    model: 'claude-haiku-5-5',
    permissionMode: 'dontAsk',
    persistSession: false,
    settingSources: [],
    settings: {
      autoMemoryEnabled: false,
      autoDreamEnabled: false,
      enabledPlugins: {
        'cc-plugin-agents-md@builtin': false,
        'cc-plugin-privacy@builtin': false,
        'cc-plugin-plugin-authoring@builtin': false,
        'cc-plugin-verbs@builtin': false,
      },
    },
    skills: [],
    strictMcpConfig: true,
    tools: [],
    verbatimPrompts: true,
  });
});

test('it passes the subprocess no variable beyond its own list, so no API key can reach it', async () => {
  const ctx = setupTest({ programs: [] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.ask('Hello.');

  expect(Object.keys(ctx.claude.seen.options[0]?.env ?? {}).toSorted()).toStrictEqual([
    'CLAUDE_CODE_DISABLE_BUNDLED_SKILLS',
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'CLAUDE_CONFIG_DIR',
    'ENABLE_TOOL_SEARCH',
    'HOME',
    'PATH',
  ]);
});

test.each([
  [
    { extraTools: ['ToolSearch'] },
    'visible tools are [mcp__nixie__execute, ToolSearch]; expected only mcp__nixie__execute',
  ],
  [
    { extraTools: ['Bash'] },
    'visible tools are [mcp__nixie__execute, Bash]; expected only mcp__nixie__execute',
  ],
  [
    { apiKeySource: 'ANTHROPIC_API_KEY' as const },
    'credential source is ANTHROPIC_API_KEY; this harness runs only on a Claude plan',
  ],
  [
    { apiKeySource: 'apiKeyHelper' as const },
    'credential source is apiKeyHelper; this harness runs only on a Claude plan',
  ],
  [{ model: 'claude-sonnet-5-5' }, 'session model is claude-sonnet-5-5; expected claude-haiku-5-5'],
  [
    { extraMcpServers: [{ name: 'claude.ai Gmail', status: 'connected' }] },
    'MCP servers are [{"name":"nixie","status":"connected"},{"name":"claude.ai Gmail","status":"connected"}]; expected only nixie, connected',
  ],
  [{ plugins: ['cc-plugin-privacy'] }, 'plugins loaded: [cc-plugin-privacy]; expected none'],
  [{ strayToolUse: 'Bash' }, 'model called Bash'],
  [{ usageModels: ['claude-haiku-5-5', 'claude-opus-5-5'] }, 'turn used claude-opus-5-5'],
  [{ answerModel: 'claude-sonnet-5-5' }, 'model claude-sonnet-5-5 answered'],
  [{ skills: ['garden-notes'] }, 'skill garden-notes loaded; expected none'],
])('it refuses the turn for %o', async (fields, reason) => {
  const ctx = setupTest({ programs: ['return 1'], ...fields }, [
    { kind: 'done', steps: [], result: 1 },
  ]);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ outcome: record.outcome, reason: record.reason }).toStrictEqual({
    outcome: 'refused',
    reason,
  });
});

test.each([
  [{ extraTools: ['ToolSearch'] }],
  [{ apiKeySource: 'ANTHROPIC_API_KEY' as const }],
  [{ plugins: ['cc-plugin-privacy'] }],
  [{ skills: ['garden-notes'] }],
  [{ strayToolUse: 'Bash' }],
  [{ answerModel: 'claude-sonnet-5-5' }],
  [{ model: 'claude-sonnet-5-5', callInTeardown: true }],
])(
  'it sends no program to execute once init or the model breaks a rule, even one the CLI sends late: %o',
  async (fields) => {
    const ctx = setupTest({ programs: ['return 1'], ...fields }, [
      { kind: 'done', steps: [], result: 1 },
    ]);

    const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
    const record = await session.ask('Hello.');

    expect({ received: ctx.fake.received, calls: record.calls }).toStrictEqual({
      received: [],
      calls: [],
    });
  },
);

test('it accepts the doctor skill that Claude Code lists even with bundled skills off', async () => {
  const ctx = setupTest({ programs: [], skills: ['doctor'] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect(record).toStrictEqual({
    model: 'claude-haiku-5-5',
    tools: ['mcp__nixie__execute'],
    calls: [],
    reply: 'Reminder set.',
    outcome: 'replied',
    reason: '',
    evidence: {
      requestedModel: 'claude-haiku-5-5',
      initModel: 'claude-haiku-5-5',
      apiKeySource: 'none',
      visibleTools: ['mcp__nixie__execute'],
      mcpServers: [{ name: 'nixie', status: 'connected' }],
      skills: ['doctor'],
      plugins: [],
      toolUses: [],
      responseModels: ['claude-haiku-5-5'],
      usageModels: ['claude-haiku-5-5'],
      denied: [],
    },
  });
});

test('it fails a turn whose result arrives without an init message', async () => {
  const ctx = setupTest({ programs: [], skipInit: true }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ outcome: record.outcome, reason: record.reason }).toStrictEqual({
    outcome: 'failed',
    reason: 'the result came without an init message',
  });
});

test('it reports an ended sign-in at startup as a blocked turn with its reason', async () => {
  const ctx = setupTest({ programs: [], startupFailure: 'org_signin_ended' }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ outcome: record.outcome, reason: record.reason }).toStrictEqual({
    outcome: 'blocked',
    reason: 'startup: org_signin_ended: Sign in again to keep using Claude.',
  });
});

test('it returns a closed turn only after its running program finishes, with that program recorded', async () => {
  const ctx = setupTest({ programs: [], detachCall: true }, [
    { kind: 'done', steps: [], result: 1 },
  ]);

  ctx.fake.hold();

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  const pending = session.ask('Hello.');

  await ctx.fake.started;

  const closing = session.close();

  ctx.fake.release();

  const record = await pending;

  await closing;

  expect(record.calls).toStrictEqual([
    { code: 'return 1', run: { kind: 'done', steps: [], result: 1 } },
  ]);
});

test.each([
  ['rate_limit' as const, 'blocked' as const, 'account: rate_limit'],
  ['authentication_failed' as const, 'blocked' as const, 'account: authentication_failed'],
  ['model_not_found' as const, 'failed' as const, 'API error: model_not_found'],
  ['overloaded' as const, 'failed' as const, 'API error: overloaded'],
])('it reports the API error %s as a %s turn', async (apiError, outcome, reason) => {
  const ctx = setupTest({ programs: [], error: apiError }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ outcome: record.outcome, reason: record.reason }).toStrictEqual({ outcome, reason });
});

test('it fails a turn whose result is flagged as an error', async () => {
  const ctx = setupTest({ programs: [], resultError: 'API Error: 529 overloaded' }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ outcome: record.outcome, reason: record.reason, reply: record.reply }).toStrictEqual({
    outcome: 'failed',
    reason: 'API Error: 529 overloaded',
    reply: '',
  });
});

test('it records the tools the SDK denied during the turn', async () => {
  const ctx = setupTest({ programs: [], deniedTools: ['WebSearch'] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect(record.evidence.denied).toStrictEqual(['WebSearch']);
});

test('it returns a stopped run to the model as a tool error', async () => {
  const ctx = setupTest({ programs: ['return await api.notebook.search({})'] }, [
    { kind: 'stopped', steps: [], reason: 'invalid input for notebook.search' },
  ]);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.ask('Find my orchard notes.');

  expect(ctx.claude.seen.toolResults).toStrictEqual([
    {
      content: [
        {
          type: 'text',
          text: '{"kind":"stopped","steps":[],"reason":"invalid input for notebook.search"}',
        },
      ],
      isError: true,
    },
  ]);
});

test('it aborts the running query and reports the turn stopped when the listen signal aborts', async () => {
  const ctx = setupTest({ programs: [], hang: true }, []);

  const stop = new AbortController();

  const session = await ctx.listen(ctx.fake.execute, stop.signal);

  const pending = session.ask('Hello.');

  stop.abort();

  const record = await pending;

  expect(record).toMatchObject({ outcome: 'failed', reason: 'the turn was stopped' });
});

test('it settles close only after the running turn ends', async () => {
  const ctx = setupTest({ programs: [], hang: true }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  const pending = session.ask('Hello.');

  await session.close();

  expect(Bun.peek.status(pending)).toBe('fulfilled');
});

test.each([
  [{ throwText: 'request failed with header Bearer fake-plan-token' }],
  [{ resultError: 'API Error: 401 for token fake-plan-token' }],
])('it keeps the plan token out of the turn record when the CLI echoes it: %o', async (fields) => {
  const ctx = setupTest({ programs: [], ...fields }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({
    leaked: JSON.stringify(record).includes('fake-plan-token'),
    redacted: record.reason.includes('[redacted]'),
  }).toStrictEqual({ leaked: false, redacted: true });
});

test('it rejects an ask after close and starts no Claude Code session', async () => {
  const ctx = setupTest({ programs: [] }, []);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.close();

  const asked = session.ask('Hello.');

  expect(asked).rejects.toThrow('the session is closed');
  expect(ctx.claude.seen.options).toStrictEqual([]);
});

test('it hands the model a 16,000-character result whole', async () => {
  const result = 'x'.repeat(16_000);
  const ctx = setupTest({ programs: ['return 1'] }, [{ kind: 'done', steps: [], result }]);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  await session.ask('Hello.');

  expect(ctx.claude.seen.toolResults).toStrictEqual([
    {
      content: [{ type: 'text', text: JSON.stringify({ kind: 'done', steps: [], result }) }],
      isError: false,
    },
  ]);
});

test('it stops a running program when Claude Code drops the turn, and still returns the record', async () => {
  const dropped = Promise.withResolvers<undefined>();

  const ctx = setupTest({ programs: [], disconnectAfter: dropped.promise }, [
    { kind: 'done', steps: [], result: 1 },
  ]);

  ctx.fake.hold();

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);

  const pending = session.ask('Hello.');

  await ctx.fake.started;

  dropped.resolve(undefined);

  const record = await pending;

  expect({ outcome: record.outcome, reason: record.reason }).toStrictEqual({
    outcome: 'failed',
    reason: 'the session ended without a result',
  });
});

test('it tells the model a result over 40,000 characters is too long, and records the run', async () => {
  const result = 'x'.repeat(40_000);
  const ctx = setupTest({ programs: ['return 1'] }, [{ kind: 'done', steps: [], result }]);

  const session = await ctx.listen(ctx.fake.execute, new AbortController().signal);
  const record = await session.ask('Hello.');

  expect({ sent: ctx.claude.seen.toolResults, calls: record.calls }).toStrictEqual({
    sent: [
      {
        content: [
          {
            type: 'text',
            text: "The run's result was 40038 characters, over the 40000 you can read. Return less.",
          },
        ],
        isError: true,
      },
    ],
    calls: [{ code: 'return 1', run: { kind: 'done', steps: [], result } }],
  });
});
