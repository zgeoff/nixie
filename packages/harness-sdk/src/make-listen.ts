import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { BUILTIN_TOOL_NAMES, createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { Execute, Run } from '@heynixie/core';
import { formatIndex } from '@heynixie/core';
import { z } from 'zod';
import { buildTurnState } from './build-turn-state.ts';
import { collectMessage } from './collect-message.ts';
import { MODEL, SERVER_NAME, TOOL_NAME, VISIBLE_TOOL } from './constants.ts';
import { isSettled } from './is-settled.ts';
import type {
  HarnessSettings,
  Query,
  SDKListen,
  SDKSession,
  SDKTurnRecord,
  TurnRecord,
} from './types.ts';

// Each ask is one fresh Claude Code session with no memory of earlier asks.
export function makeListen(query: Query, settings: HarnessSettings): SDKListen {
  return (execute, signal) => {
    const session = new AbortController();

    const turnContext = {
      query,
      settings,
      execute,
      signal: AbortSignal.any([signal, session.signal]),
    };

    const inFlight = new Set<Promise<SDKTurnRecord>>();

    const opened: SDKSession = {
      close: async () => {
        session.abort();

        await Promise.allSettled(inFlight);
      },
      ask: (text) => {
        const turn = runTurn(turnContext, text);

        inFlight.add(turn);

        return untrackTurn(turn, inFlight);
      },
    };

    return Promise.resolve(opened);
  };
}

interface TurnContext {
  query: Query;
  settings: HarnessSettings;
  execute: Execute;
  signal: AbortSignal;
}

async function runTurn(context: TurnContext, text: string): Promise<SDKTurnRecord> {
  const turn = new AbortController();

  const stop = () => {
    turn.abort();
  };

  context.signal.addEventListener('abort', stop, { once: true });

  if (context.signal.aborted) {
    turn.abort();
  }

  const calls: TurnRecord['calls'] = [];
  let state = buildTurnState();

  try {
    const options = createSessionOptions(context, turn, calls);

    for await (const message of context.query({ prompt: text, options })) {
      state = collectMessage(state, message);

      if (isSettled(state)) {
        turn.abort();
        break;
      }
    }
  } catch (error) {
    if (!isSettled(state)) {
      state = { ...state, outcome: 'failed', reason: String(error) };
    }
  } finally {
    context.signal.removeEventListener('abort', stop);
  }

  const endReason = turn.signal.aborted
    ? 'the turn was stopped'
    : 'the session ended without a result';

  return {
    model: state.evidence.initModel,
    tools: state.evidence.visibleTools,
    calls,
    reply: state.reply,
    outcome: state.outcome === 'pending' ? 'failed' : state.outcome,
    reason: state.outcome === 'pending' ? endReason : state.reason,
    evidence: state.evidence,
  };
}

const MAX_TURNS = 8;
const TOOL_TIMEOUT_MS = 30_000;

// Claude Code loads these with an empty home; each can add context or hooks to the session.
const BUILTIN_PLUGINS = [
  'cc-plugin-agents-md@builtin',
  'cc-plugin-privacy@builtin',
  'cc-plugin-plugin-authoring@builtin',
  'cc-plugin-verbs@builtin',
];

const SYSTEM_PROMPT =
  'You are an assistant. Act only through the execute tool; its description lists what you can ' +
  'reach. When the request is done or cannot be done, reply to the user in one or two sentences.';

// Creates the in-process execute server and the options that start Claude Code around it.
function createSessionOptions(
  context: TurnContext,
  controller: AbortController,
  calls: TurnRecord['calls'],
): Options {
  const executeTool = tool(
    TOOL_NAME,
    formatIndex(context.execute.index),
    { code: z.string() },
    async (input) => {
      const run = await context.execute({ code: input.code }, controller.signal);

      calls.push({ code: input.code, run });

      return {
        content: [{ type: 'text' as const, text: renderRun(run) }],
        isError: run.kind === 'stopped',
      };
    },
  );

  const server = createSdkMcpServer({ name: SERVER_NAME, tools: [executeTool], alwaysLoad: true });
  const token = context.settings.oauthToken;

  return {
    abortController: controller,
    allowedTools: [VISIBLE_TOOL],
    cwd: context.settings.workDir,
    disallowedTools: [...BUILTIN_TOOL_NAMES],

    // Replaces the inherited environment, so ANTHROPIC_API_KEY and the owner's config never reach
    // the subprocess. CLAUDE_CODE_DISABLE_BUNDLED_SKILLS is undocumented; the init probe shows it
    // drops every bundled skill but doctor.
    env: {
      ...(token === undefined ? {} : { CLAUDE_CODE_OAUTH_TOKEN: token }),
      CLAUDE_CONFIG_DIR: context.settings.workDir,
      CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      ENABLE_TOOL_SEARCH: 'false',
      HOME: context.settings.workDir,
      PATH: context.settings.path,
    },
    maxTurns: MAX_TURNS,
    mcpServers: { [SERVER_NAME]: { ...server, timeout: TOOL_TIMEOUT_MS } },
    model: MODEL,
    permissionMode: 'dontAsk',
    persistSession: false,
    settingSources: [],
    settings: {
      autoMemoryEnabled: false,
      autoDreamEnabled: false,
      enabledPlugins: Object.fromEntries(BUILTIN_PLUGINS.map((id) => [id, false])),
    },
    skills: [],
    strictMcpConfig: true,
    systemPrompt: SYSTEM_PROMPT,
    tools: [],
  };
}

const MAX_RESULT_CHARS = 16_000;

function renderRun(run: Run): string {
  const text = JSON.stringify(run);

  return text.length <= MAX_RESULT_CHARS
    ? text
    : `${text.slice(0, MAX_RESULT_CHARS)}… [cut at ${MAX_RESULT_CHARS} characters]`;
}

async function untrackTurn(
  turn: Promise<SDKTurnRecord>,
  inFlight: Set<Promise<SDKTurnRecord>>,
): Promise<SDKTurnRecord> {
  try {
    return await turn;
  } finally {
    inFlight.delete(turn);
  }
}
