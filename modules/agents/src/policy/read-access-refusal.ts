import type { PolicyInput } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { readAgent } from '../state/read-agent.ts';
import type { AgentReadParts } from '../state/read-agents.ts';
import { readDoneFor } from '../state/read-done-for.ts';
import type { AgentsReadTx } from '../state/types.ts';
import type { AgentRead, AgentsOptions } from '../types.ts';

interface AccessParts {
  readonly versions: AgentReadParts['versions'];
  readonly options: AgentReadParts['options'] &
    Pick<AgentsOptions, 'keptOperations' | 'memoryOperations'>;
}

// Why the profile of the agent that acts, or of one the work is done for, refuses the operation, or
// null. An agent's script runs under the assistant's name, so the actor alone doesn't say whose work
// it is.
export async function readAccessRefusal(
  tx: AgentsReadTx,
  parts: AccessParts,
  asked: Pick<PolicyInput, 'actor' | 'operation' | 'cause'>,
): Promise<string | null> {
  const acting = await readAgent(tx, parts, { kind: 'actor', actorID: asked.actor.id });
  const doneFor = await readDoneFor(tx, parts, asked.cause);

  for (const stored of [...(acting === null ? [] : [acting]), ...doneFor]) {
    const refusal = pickAgentRefusal(stored.read, asked.operation, parts.options);

    if (refusal !== null) {
      return refusal;
    }
  }

  return null;
}

function pickAgentRefusal(
  read: AgentRead,
  operation: string,
  options: AccessParts['options'],
): string | null {
  invariant(read.kind !== 'missing', 'a registered agent is never missing');

  return match(read)
    .with({ identity: { isOriginal: true } }, () => null)
    .with({ kind: 'retired' }, () => 'the agent is retired')
    .with({ kind: 'forgotten' }, () => 'the agent is forgotten')
    .with({ kind: 'held' }, () => "the agent's settings can't be read")
    .with({ kind: 'active' }, (active) => pickProfileRefusal(active, operation, options))
    .exhaustive();
}

function pickProfileRefusal(
  read: Extract<AgentRead, { readonly kind: 'active' }>,
  operation: string,
  options: AccessParts['options'],
): string | null {
  if (!read.profile.sharedMemory && options.memoryOperations.includes(operation)) {
    return 'the agent has no shared memory';
  }

  const isGiven =
    read.access.kind === 'distribution' ||
    read.access.operations.includes(operation) ||
    options.keptOperations.includes(operation);

  return isGiven ? null : "it is not among the agent's tools";
}
