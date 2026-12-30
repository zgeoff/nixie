import { isUseAllowed } from '@heynixie/kernel';
import type { PolicyInput } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { pickAccountLimits } from '../grant/pick-account-limits.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentReadParts } from '../state/read-agents.ts';
import type { AgentsReadTx } from '../state/types.ts';
import type { AgentRead, AgentsOptions } from '../types.ts';

interface AccessParts {
  readonly versions: AgentReadParts['versions'];
  readonly options: AgentReadParts['options'] &
    Pick<AgentsOptions, 'keptOperations' | 'memoryOperations' | 'accounts'>;
}

export async function readAccessRefusal(
  tx: AgentsReadTx,
  parts: AccessParts,
  asked: Pick<PolicyInput, 'actor' | 'operation' | 'impact'>,
): Promise<string | null> {
  const acting = await readAgent(tx, parts, { kind: 'actor', actorID: asked.actor.id });

  return acting === null ? null : pickAgentRefusal(acting.read, asked, parts.options);
}

function pickAgentRefusal(
  read: AgentRead,
  asked: Pick<PolicyInput, 'operation' | 'impact'>,
  options: AccessParts['options'],
): string | null {
  invariant(read.kind !== 'missing', 'a registered agent is never missing');

  return match(read)
    .with({ kind: 'retired' }, () => 'the agent is retired')
    .with({ kind: 'forgotten' }, () => 'the agent is forgotten')
    .with({ kind: 'held' }, () => "the agent's settings can't be read")
    .with({ kind: 'active' }, (active) => pickProfileRefusal(active, asked, options))
    .exhaustive();
}

function pickProfileRefusal(
  read: Extract<AgentRead, { readonly kind: 'active' }>,
  asked: Pick<PolicyInput, 'operation' | 'impact'>,
  options: AccessParts['options'],
): string | null {
  const operation = asked.operation;

  if (!read.profile.sharedMemory && options.memoryOperations.includes(operation)) {
    return 'the agent has no shared memory';
  }

  const isGiven =
    read.access.kind === 'distribution' ||
    read.access.operations.includes(operation) ||
    options.keptOperations.includes(operation);

  if (!isGiven) {
    return "it is not among the agent's tools";
  }

  const limits = pickAccountLimits(read.profile.accounts, options.accounts.types);

  return asked.impact.uses?.some((used) => !isUseAllowed(limits, used)) === true
    ? "it uses an account outside the agent's settings"
    : null;
}
