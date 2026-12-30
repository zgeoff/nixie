import type { ItemRead } from '@heynixie/versions';
import { LIFETIME_SUBJECT_TYPE, UNREADABLE_LABEL } from '../constants.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentAccess, AgentIdentity, AgentRead, AgentsOptions } from '../types.ts';
import type { IdentityRow } from './types.ts';

export type AgentReadOptions = Pick<AgentsOptions, 'originalActor' | 'listPermitted'>;

// What one agent's identity row and current version say about it now.
export function toAgentRead(
  row: IdentityRow,
  read: ItemRead<AgentBody>,
  options: AgentReadOptions,
): AgentRead {
  const isOriginal = row.is_original === 1;

  const identity: AgentIdentity = {
    agentID: row.agent_id,
    actor: {
      id: row.actor_id,
      label: read.kind === 'found' ? read.item.body.name : UNREADABLE_LABEL,
    },
    isOriginal,
    lifetime:
      row.lifetime_id === null ? null : { type: LIFETIME_SUBJECT_TYPE, id: row.lifetime_id },
  };

  if (read.kind === 'forgotten') {
    return { kind: 'forgotten', identity };
  }

  if (read.kind !== 'found') {
    return { kind: 'held', reason: 'unreadable', identity };
  }

  if (isOriginal && row.actor_id !== options.originalActor.id) {
    return { kind: 'held', reason: 'mismatched-original', identity };
  }

  if (read.item.state === 'retired') {
    return { kind: 'retired', identity };
  }

  const body = read.item.body;

  return {
    kind: 'active',
    identity,
    profile: {
      name: body.name,
      persona: body.persona,
      instructions: body.instructions,
      model: body.model,
      sharedMemory: body.sharedMemory,
      accounts: body.accounts ?? null,
      skills: body.skills ?? null,
      places: body.places ?? null,
      version: read.item.version,
    },
    access: toAccess(body, options),
  };
}

// Only the operations that are still permitted, so a narrower distribution narrows every agent.
function toAccess(body: AgentBody, options: AgentReadOptions): AgentAccess {
  if (body.usesDefaultTools === true) {
    return { kind: 'distribution' };
  }

  const permitted = new Map(
    options.listPermitted().map((tool) => [tool.operation, tool.covers ?? []]),
  );

  return {
    kind: 'listed',
    operations: body.operations.flatMap((operation) => {
      const covered = permitted.get(operation);

      return covered === undefined ? [] : [operation, ...covered];
    }),
  };
}
