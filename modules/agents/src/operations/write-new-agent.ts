import invariant from 'tiny-invariant';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import { registeredOutputSchema } from '../schema/constants.ts';
import type { RegisteredOutput } from '../schema/constants.ts';
import type { AgentsWriteTx } from '../state/types.ts';
import { writeRegistration } from '../state/write-registration.ts';
import type { AgentsParts } from './types.ts';

interface NewAgent {
  readonly body: AgentBody;
  readonly clonedFrom: string | null;
}

// Registers the agent under an actor of its own.
export async function writeNewAgent(
  tx: AgentsWriteTx,
  parts: AgentsParts,
  agent: NewAgent,
): Promise<RegisteredOutput> {
  const actorID = tx.newID();

  invariant(
    parts.options.installedActors.every((actor) => actor.id !== actorID),
    'a new actor ID never takes the place of an installed actor',
  );

  const written = await writeRegistration(tx, parts.versions, {
    body: agent.body,
    identity: { actorID, isOriginal: false, clonedFrom: agent.clonedFrom, lifetimeID: tx.newID() },
  });

  invariant(written.kind === 'applied', 'a planned agent has a body the schema takes');

  return registeredOutputSchema.parse({
    agentID: written.item.item.id,
    version: written.item.version,
  });
}
