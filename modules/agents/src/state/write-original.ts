import invariant from 'tiny-invariant';
import type { OriginalRegistration } from '../types.ts';
import type { AgentVersions } from './create-agent-versions.ts';
import type { AgentsWriteTx } from './types.ts';
import { writeRegistration } from './write-registration.ts';

interface OriginalParts {
  readonly versions: AgentVersions;
  readonly originalActor: { readonly id: string; readonly label: string };
}

// Records the original agent once, under the installed assistant's actor.
export async function writeOriginal(
  tx: AgentsWriteTx,
  parts: OriginalParts,
): Promise<OriginalRegistration> {
  const existing = await tx.db
    .selectFrom('agents_identities')
    .select(['agent_id', 'actor_id'])
    .where('is_original', '=', 1)
    .executeTakeFirst();

  if (existing !== undefined) {
    return {
      kind: existing.actor_id === parts.originalActor.id ? 'kept' : 'mismatched',
      agentID: existing.agent_id,
    };
  }

  const written = await writeRegistration(tx, parts.versions, {
    body: {
      name: parts.originalActor.label,
      persona: null,
      instructions: null,
      model: null,
      sharedMemory: true,
      operations: [],
      usesDefaultTools: true,
    },
    identity: {
      actorID: parts.originalActor.id,
      isOriginal: true,
      clonedFrom: null,
      lifetimeID: tx.newID(),
    },
  });

  invariant(written.kind === 'applied', 'the original agent has a body the schema takes');

  return { kind: 'registered', agentID: written.item.item.id };
}
