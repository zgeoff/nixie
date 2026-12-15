import type {
  McpServerConfig,
  SDKAssistantMessage,
  SDKAssistantMessageError,
  SDKMessage,
  SDKResultMessage,
  SDKResultSuccess,
  SDKStartupFailureReason,
  SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { Query, QueryParams } from '../types.ts';
import { connectServerClient } from './connect-server-client.ts';

export interface FakeTurn {
  programs: string[];
  extraTools?: string[];
  apiKeySource?: SDKSystemMessage['apiKeySource'];
  model?: string;
  strayToolUse?: string;
  error?: SDKAssistantMessageError;
  usageModels?: string[];

  // Waits after init until the query is aborted, like a model that is still thinking.
  hang?: boolean;
  extraMcpServers?: { name: string; status: string }[];
  plugins?: string[];

  // Ends the turn on an API error the way the CLI does: a success result flagged as an error.
  resultError?: string;
  deniedTools?: string[];
  answerModel?: string;
  skills?: string[];
  skipInit?: boolean;
  startupFailure?: SDKStartupFailureReason;

  throwText?: string;

  // Calls execute while the harness tears the refused turn down, as a late MCP request would.
  callInTeardown?: boolean;

  // Starts an execute call, then ends the stream once this settles, without waiting for the call.
  disconnectAfter?: Promise<unknown>;

  // Starts an execute call and waits for the abort without waiting for the call to finish.
  detachCall?: boolean;
}

export interface FakeSeen {
  options: QueryParams['options'][];
  listedTools: unknown[];
  toolResults: unknown[];
}

// Stands in for the Claude Code subprocess. It reaches the in-process execute server over MCP,
// reports init the way the CLI does, and calls the tool once per program.
export function buildFakeClaudeCode(turn: FakeTurn): { query: Query; seen: FakeSeen } {
  const seen: FakeSeen = { options: [], listedTools: [], toolResults: [] };

  return { query: (params) => runFakeQuery(turn, seen, params), seen };
}

type ServerClient = Awaited<ReturnType<typeof connectServerClient>>;

interface VisibleTool {
  name: string;
  client: ServerClient;
  tool: string;
}

async function* runFakeQuery(
  turn: FakeTurn,
  seen: FakeSeen,
  params: QueryParams,
): AsyncGenerator<SDKMessage> {
  seen.options.push(params.options);

  const servers = Object.entries(params.options.mcpServers ?? {});

  const clients = await Promise.all(servers.map((entry) => connectServer(entry[0], entry[1])));

  const visible: VisibleTool[] = [];

  for (const connected of clients) {
    const listed = await connected.client.listTools();

    seen.listedTools.push(...listed);

    for (const listedTool of listed) {
      visible.push({
        name: `mcp__${connected.key}__${listedTool.name}`,
        client: connected.client,
        tool: listedTool.name,
      });
    }
  }

  const model = turn.model ?? params.options.model ?? '';
  const answerModel = turn.answerModel ?? model;
  const signal = params.options.abortController?.signal;
  const [target] = visible;

  if (turn.startupFailure !== undefined) {
    yield buildMockStartupFailure(turn.startupFailure);

    return;
  }

  try {
    if (turn.skipInit !== true) {
      yield buildMockInit({
        model,
        apiKeySource: turn.apiKeySource ?? 'none',
        tools: [...visible.map((entry) => entry.name), ...(turn.extraTools ?? [])],
        skills: turn.skills ?? [],
        plugins: turn.plugins ?? [],
        mcpServers: [
          ...clients.map((connected) => ({ name: connected.key, status: 'connected' })),
          ...(turn.extraMcpServers ?? []),
        ],
      });
    }
  } finally {
    if (turn.callInTeardown === true && target !== undefined) {
      const late = await target.client.callTool(target.tool, { code: 'return 1' });

      seen.toolResults.push(late);
    }
  }

  if (turn.disconnectAfter !== undefined && target !== undefined) {
    seen.toolResults.push(target.client.callTool(target.tool, { code: 'return 1' }));

    await turn.disconnectAfter;

    return;
  }

  if (turn.detachCall === true && target !== undefined) {
    const detached = target.client.callTool(target.tool, { code: 'return 1' });

    await waitForAbort(signal);

    seen.toolResults.push(detached);

    return;
  }

  if (turn.throwText !== undefined) {
    throw new Error(turn.throwText);
  }

  if (turn.hang === true) {
    await waitForAbort(signal);

    return;
  }

  if (turn.error !== undefined) {
    yield buildMockAssistant(answerModel, [], turn.error);

    return;
  }

  if (turn.strayToolUse !== undefined) {
    yield buildMockAssistant(answerModel, [turn.strayToolUse]);
  }

  for (const code of turn.programs) {
    if (target === undefined || signal?.aborted === true) {
      return;
    }

    yield buildMockAssistant(answerModel, [target.name]);

    const result = await target.client.callTool(target.tool, { code });

    seen.toolResults.push(result);
  }

  yield buildMockAssistant(answerModel, []);

  yield buildMockResult({
    usageModels: turn.usageModels ?? [model],
    reply: turn.resultError ?? 'Reminder set.',
    isError: turn.resultError !== undefined,
    deniedTools: turn.deniedTools ?? [],
  });
}

async function connectServer(key: string, config: McpServerConfig) {
  if (config.type !== 'sdk') {
    throw new Error(`the fake connects only in-process servers, not ${key}`);
  }

  const client = await connectServerClient(config.instance);

  return { key, client };
}

function buildMockStartupFailure(reason: SDKStartupFailureReason): SDKResultMessage {
  const success = buildMockResult({ usageModels: [], reply: '', isError: true, deniedTools: [] });
  const { result: _result, ...rest } = success;

  return {
    ...rest,
    subtype: 'error_during_execution',
    errors: ['Sign in again to keep using Claude.'],
    startup_failure_reason: reason,
  };
}

interface MockResultFields {
  usageModels: string[];
  reply: string;
  isError: boolean;
  deniedTools: string[];
}

function buildMockResult(fields: MockResultFields): SDKResultSuccess {
  return {
    type: 'result',
    subtype: 'success',
    duration_ms: 0,
    duration_api_ms: 0,
    is_error: fields.isError,
    num_turns: 1,
    result: fields.reply,
    stop_reason: 'end_turn',
    total_cost_usd: 0,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
      fallback_credit: { status: { type: 'not_applied', reason: 'not_enabled' } },
      output_tokens_details: { thinking_tokens: 0 },
      inference_geo: '',
      iterations: [],
      server_tool_use: { web_fetch_requests: 0, web_search_requests: 0 },
      service_tier: 'standard',
      speed: 'standard',
    },
    modelUsage: Object.fromEntries(
      fields.usageModels.map((name) => [
        name,
        {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          webSearchRequests: 0,
          costUSD: 0,
          contextWindow: 0,
          maxOutputTokens: 0,
        },
      ]),
    ),
    permission_denials: fields.deniedTools.map((name, index) => ({
      tool_name: name,
      tool_use_id: `toolu_denied_${index}`,
      tool_input: {},
    })),
    uuid: '00000000-0000-4000-8000-000000000003',
    session_id: 'fake-session',
  };
}

interface MockInitFields {
  model: string;
  apiKeySource: SDKSystemMessage['apiKeySource'];
  tools: string[];
  skills: string[];
  plugins: string[];
  mcpServers: { name: string; status: string }[];
}

function buildMockInit(fields: MockInitFields): SDKSystemMessage {
  return {
    type: 'system',
    subtype: 'init',
    apiKeySource: fields.apiKeySource,
    claude_code_version: '0.0.0-fake',
    cwd: '/fake',
    tools: fields.tools,
    mcp_servers: fields.mcpServers,
    model: fields.model,
    permissionMode: 'dontAsk',
    slash_commands: [],
    output_style: 'default',
    skills: fields.skills,
    plugins: fields.plugins.map((name) => ({ name, path: `/fake/plugins/${name}` })),
    uuid: '00000000-0000-4000-8000-000000000001',
    session_id: 'fake-session',
  };
}

function waitForAbort(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal === undefined || signal.aborted) {
      resolve();

      return;
    }

    signal.addEventListener('abort', () => {
      resolve();
    });
  });
}

function buildMockAssistant(
  model: string,
  toolNames: string[],
  error?: SDKAssistantMessageError,
): SDKAssistantMessage {
  const content = toolNames.map((name, index) => ({
    type: 'tool_use' as const,
    id: `toolu_fake_${index}`,
    name,
    input: {},
  }));

  return {
    type: 'assistant',
    message: {
      id: 'msg_fake',
      type: 'message',
      role: 'assistant',
      model,
      content,
      container: null,
      diagnostics: null,
      stop_details: null,
      context_management: null,
      stop_reason: toolNames.length > 0 ? 'tool_use' : 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation: null,
        fallback_credit: null,
        output_tokens_details: null,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        inference_geo: null,
        iterations: null,
        server_tool_use: null,
        service_tier: null,
        speed: null,
      },
    },
    parent_tool_use_id: null,
    ...(error === undefined ? {} : { error }),
    uuid: '00000000-0000-4000-8000-000000000002',
    session_id: 'fake-session',
  };
}
