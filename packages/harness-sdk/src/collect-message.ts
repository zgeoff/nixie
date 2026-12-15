import type {
  SDKMessage,
  SDKResultMessage,
  SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { P, match } from 'ts-pattern';
import { MODEL, SERVER_NAME, VISIBLE_TOOL } from './constants.ts';
import { isSettled } from './is-settled.ts';
import type { Evidence, TurnState } from './types.ts';

const BLOCKING_ERRORS = new Set([
  'authentication_failed',
  'oauth_org_not_allowed',
  'account_on_hold',
  'verification_required',
  'billing_error',
  'rate_limit',
]);

// Folds one SDK message into the turn.
export function collectMessage(state: TurnState, message: SDKMessage): TurnState {
  if (isSettled(state)) {
    return state;
  }

  return match(message)
    .with({ type: 'system', subtype: 'init' }, (init) => collectInit(state, init))
    .with({ type: 'assistant' }, (assistant) => {
      const toolUses = assistant.message.content.flatMap((block) =>
        block.type === 'tool_use' ? [block.name] : [],
      );

      const next = {
        ...state,
        evidence: {
          ...state.evidence,
          toolUses: [...state.evidence.toolUses, ...toolUses],
          responseModels: [...new Set([...state.evidence.responseModels, assistant.message.model])],
        },
      };

      const stray = toolUses.find((name) => name !== VISIBLE_TOOL);
      const model = assistant.message.model;

      if (assistant.error !== undefined) {
        return BLOCKING_ERRORS.has(assistant.error)
          ? { ...next, outcome: 'blocked' as const, reason: `account: ${assistant.error}` }
          : { ...next, outcome: 'failed' as const, reason: `API error: ${assistant.error}` };
      }

      if (model !== MODEL) {
        return { ...next, outcome: 'refused' as const, reason: `model ${model} answered` };
      }

      return stray === undefined
        ? next
        : { ...next, outcome: 'refused' as const, reason: `model called ${stray}` };
    })
    .with({ type: 'result' }, (result) => collectResult(state, result))
    .otherwise(() => state);
}

function collectInit(state: TurnState, init: SDKSystemMessage): TurnState {
  const evidence = {
    ...state.evidence,
    initModel: init.model,
    apiKeySource: init.apiKeySource,
    visibleTools: init.tools,
    mcpServers: init.mcp_servers.map((server) => ({ name: server.name, status: server.status })),
    skills: init.skills,
    plugins: init.plugins.map((plugin) => plugin.name),
  };

  const reason = pickInitProblem(evidence);

  return reason === undefined
    ? { ...state, evidence }
    : { ...state, evidence, outcome: 'refused', reason };
}

// Claude Code lists this bundled skill even with bundled skills turned off. No Skill tool can call it.
const UNREMOVABLE_SKILLS = new Set(['doctor']);

// The init message arrives before the first model request, so a refusal here costs no tokens.
function pickInitProblem(evidence: Evidence): string | undefined {
  if (evidence.apiKeySource !== 'none') {
    return `credential source is ${evidence.apiKeySource}; this harness runs only on a Claude plan`;
  }

  if (evidence.visibleTools.length !== 1 || evidence.visibleTools[0] !== VISIBLE_TOOL) {
    return `visible tools are [${evidence.visibleTools.join(', ')}]; expected only ${VISIBLE_TOOL}`;
  }

  if (evidence.initModel !== MODEL) {
    return `session model is ${evidence.initModel}; expected ${MODEL}`;
  }

  const strangeSkill = evidence.skills.find((skill) => !UNREMOVABLE_SKILLS.has(skill));

  if (strangeSkill !== undefined) {
    return `skill ${strangeSkill} loaded; expected none`;
  }

  if (evidence.plugins.length > 0) {
    return `plugins loaded: [${evidence.plugins.join(', ')}]; expected none`;
  }

  const servers = evidence.mcpServers;

  if (
    servers.length !== 1 ||
    servers[0]?.name !== SERVER_NAME ||
    servers[0].status !== 'connected'
  ) {
    return `MCP servers are ${JSON.stringify(servers)}; expected only ${SERVER_NAME}, connected`;
  }

  return undefined;
}

function collectResult(state: TurnState, result: SDKResultMessage): TurnState {
  const usageModels = Object.keys(result.modelUsage);

  const evidence = {
    ...state.evidence,
    usageModels,
    denied: result.permission_denials.map((denial) => denial.tool_name),
  };

  const strayModel = usageModels.find((model) => model !== MODEL);

  if (strayModel !== undefined) {
    return { ...state, evidence, outcome: 'refused', reason: `turn used ${strayModel}` };
  }

  if (state.outcome === 'failed') {
    return { ...state, evidence };
  }

  return match(result)
    .with({ subtype: 'success', is_error: false }, (success) =>
      state.evidence.initModel === ''
        ? {
            ...state,
            evidence,
            outcome: 'failed' as const,
            reason: 'the result came without an init message',
          }
        : { ...state, evidence, reply: success.result, outcome: 'replied' as const },
    )
    .with({ subtype: 'success', is_error: true }, (success) => ({
      ...state,
      evidence,
      outcome: 'failed' as const,
      reason: success.result,
    }))
    .with({ subtype: P.not('success') }, (failure) =>
      failure.startup_failure_reason === undefined
        ? { ...state, evidence, outcome: 'failed' as const, reason: failure.subtype }
        : {
            ...state,
            evidence,
            outcome: 'blocked' as const,
            reason: `startup: ${failure.startup_failure_reason}: ${failure.errors.join(' ')}`,
          },
    )
    .exhaustive();
}
