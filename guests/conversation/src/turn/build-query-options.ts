import type { McpServerConfig, Options } from '@anthropic-ai/claude-agent-sdk';
import type { AgentSDKTurnProfile, HostFrame } from '@heynixie/wire/guest';
import { toolOutputLimitTokens } from '@heynixie/wire/text';
import { buildToolServerEntry } from '../utils/build-tool-server-entry';
import { findCLIPath } from '../utils/find-cli-path';
import { getConfigDir } from './get-config-dir';
import { getHome } from './get-home';
import { getWorkDir } from './get-work-dir';
import { toolSearchToolName } from './tool-search-tool-name';
import { toolServerName } from './tool-server-name';

// The guest runs only a turn whose profile is the Agent SDK's, and refuses any other before it
// starts.
export type TurnFrame = Omit<Extract<HostFrame, { type: 'turn' }>, 'profile'> & {
  readonly profile: AgentSDKTurnProfile;
};

export type SummarizeFrame = Omit<Extract<HostFrame, { type: 'summarize' }>, 'profile'> & {
  readonly profile: AgentSDKTurnProfile;
};

export interface QueryContext {
  readonly env: Readonly<Record<string, string | undefined>>;

  readonly toolServer: McpServerConfig | null;

  // the URL of the request rewriter that the CLI sends its requests to, in place of the profile's
  // base URL
  readonly rewriterURL?: string;
}

export function buildQueryOptions(
  turn: TurnFrame | SummarizeFrame,
  context: QueryContext,
): Options {
  const home = getHome(context.env);
  const resume = turn.resume ?? null;
  const cliPath = findCLIPath();

  return {
    ...(cliPath === undefined ? {} : { pathToClaudeCodeExecutable: cliPath }),
    tools: pickBuiltinTools(turn, context.toolServer),
    allowedTools: context.toolServer === null ? [] : [`mcp__${toolServerName}`],
    ...pickMaxTurns(turn, context.toolServer),
    includePartialMessages: true,

    thinking: { type: 'adaptive', display: 'summarized' },
    permissionMode: 'dontAsk',
    settingSources: [],
    strictMcpConfig: true,
    skills: [],
    verbatimPrompts: true,
    settings: {
      disableBundledSkills: true,
      autoMemoryEnabled: false,
      autoDreamEnabled: false,
      autoCompactEnabled: false,
      precomputeCompactionEnabled: false,
      idleCompaction: false,

      // Without a lifetime, the CLI writes 5-minute cache entries on an API-key or bearer profile.
      promptCacheTtl: turn.profile.cacheTTL,
    },
    mcpServers: buildMcpServers(turn, context.toolServer),
    systemPrompt: { type: 'custom', prompt: turn.systemPrompt, snapshot: false },
    cwd: getWorkDir(home),
    env: buildQueryEnv(turn, context, home),
    ...(resume === null
      ? {}
      : {
          resume: resume.sessionID,
          resumeSessionAt: resume.messageID,
          forkSession: true,
        }),
  };
}

// A profile outside Claude keeps tool search off: its upstream may not know the deferral fields
// that the CLI adds to a request, so each tool loads in full.
function pickBuiltinTools(
  turn: TurnFrame | SummarizeFrame,
  toolServer: McpServerConfig | null,
): string[] {
  return toolServer !== null && turn.profile.requestRewrite === null ? [toolSearchToolName] : [];
}

function pickMaxTurns(
  turn: TurnFrame | SummarizeFrame,
  toolServer: McpServerConfig | null,
): Pick<Options, 'maxTurns'> {
  if (toolServer === null) {
    return { maxTurns: 1 };
  }

  return turn.type === 'turn' && turn.limits.modelCalls !== null
    ? { maxTurns: turn.limits.modelCalls }
    : {};
}

function buildMcpServers(
  turn: TurnFrame | SummarizeFrame,
  toolServer: McpServerConfig | null,
): Record<string, McpServerConfig> {
  if (toolServer === null) {
    return {};
  }

  const toolCallWaitMs = turn.type === 'turn' ? turn.limits.toolCallWaitMs : null;

  return { [toolServerName]: buildToolServerEntry(toolServer, toolCallWaitMs) };
}

const passedVariables = [
  'PATH',
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'NO_PROXY',
  'no_proxy',
  'NODE_USE_ENV_PROXY',
  'SSL_CERT_FILE',
  'NODE_EXTRA_CA_CERTS',
] as const;

// The guest holds only a placeholder credential, and the sandbox's grant replaces the auth header
// on the way out.
const credentialVariables = {
  bearer: 'ANTHROPIC_AUTH_TOKEN',
  'x-api-key': 'ANTHROPIC_API_KEY',
} as const;

function buildQueryEnv(
  turn: Pick<TurnFrame, 'profile'>,
  context: Pick<QueryContext, 'env' | 'rewriterURL'>,
  home: string,
): Record<string, string> {
  const env = context.env;
  const credentialVariable = credentialVariables[turn.profile.authHeader];
  const placeholder = env[credentialVariable];

  if (placeholder === undefined || placeholder === '') {
    throw new Error(
      `the conversation guest has no placeholder credential in ${credentialVariable}`,
    );
  }

  const passed = Object.fromEntries(
    passedVariables.flatMap((name) => {
      const value = env[name];

      return value === undefined ? [] : [[name, value]];
    }),
  );

  return {
    ...passed,
    HOME: home,
    CLAUDE_CONFIG_DIR: getConfigDir(home),
    [credentialVariable]: placeholder,
    ...(context.rewriterURL === undefined
      ? {}
      : {
          NO_PROXY: appendLoopback(env['NO_PROXY']),
          no_proxy: appendLoopback(env['no_proxy']),
        }),
    ANTHROPIC_BASE_URL: context.rewriterURL ?? turn.profile.baseURL,
    ANTHROPIC_MODEL: turn.profile.model,

    // The CLI's background calls name a small model, which an endpoint that serves one model lacks.
    ANTHROPIC_SMALL_FAST_MODEL: turn.profile.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: turn.profile.model,
    CLAUDE_CODE_EFFORT_LEVEL: turn.profile.effort,

    // The sandbox's grant covers only the model API's host, so the CLI sends no other traffic.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',

    DISABLE_COMPACT: '1',
    DISABLE_AUTOUPDATER: '1',

    // the CLI saves a tool result past its tool-output limit to a file, which the model has no tool
    // to read, unless large output files are off; then it cuts the result and keeps it inline
    MAX_MCP_OUTPUT_TOKENS: String(toolOutputLimitTokens),
    ENABLE_MCP_LARGE_OUTPUT_FILES: '0',
  };
}

// The CLI reaches the request rewriter on loopback, which the sandbox's proxy must not carry.
function appendLoopback(noProxy: string | undefined): string {
  return [noProxy, '127.0.0.1'].filter((entry) => entry !== undefined && entry !== '').join(',');
}
