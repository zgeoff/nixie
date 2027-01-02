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
  if (parts.options.canGrant(action.actor)) {
    return { kind: 'authorized' };
  }

  const mayUse = (operation: string) => action.mayUse(operation);

  const stored = await readAgent(tx, parts, { kind: 'actor', actorID: action.actor.id });

  if (stored?.read.kind !== 'active') {
    return { kind: 'unknown' };
  }

  const access = stored.read.access;

  return {
    kind: 'agent',
    mayUse,
    ownOperations: access.kind === 'listed' ? access.operations : null,
  };
}
