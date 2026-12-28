import type { ActionOrigin } from '@heynixie/kernel';
import type { AgentsParts } from '../operations/types.ts';
import { readAgent } from '../state/read-agent.ts';
import type { AgentsReadTx } from '../state/types.ts';
import type { Requester } from './pick-grant.ts';

// An agent that the registry doesn't know as active asks for nothing.
export async function readRequester(
  tx: AgentsReadTx,
  parts: AgentsParts,
  action: Pick<ActionOrigin, 'actor' | 'mayUse'>,
): Promise<Requester> {
  if (parts.options.isOwner(action.actor)) {
    return { kind: 'owner' };
  }

  const mayUse = (operation: string) => action.mayUse(operation);

  // The installed assistant is the original agent, whether or not it is recorded yet.
  if (action.actor.id === parts.options.originalActor.id) {
    return { kind: 'agent', mayUse, ownOperations: null, hasSharedMemory: true };
  }

  const stored = await readAgent(tx, parts, { kind: 'actor', actorID: action.actor.id });

  if (stored?.read.kind !== 'active') {
    return { kind: 'unknown' };
  }

  const access = stored.read.access;

  return {
    kind: 'agent',
    mayUse,
    ownOperations: access.kind === 'listed' ? access.operations : null,
    hasSharedMemory: stored.read.profile.sharedMemory,
  };
}
