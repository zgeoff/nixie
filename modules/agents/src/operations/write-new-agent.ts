import invariant from 'tiny-invariant';
import { UNREADABLE_LABEL } from '../constants.ts';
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
  const actor = await parts.options.actors.createActor(tx.wired, UNREADABLE_LABEL);

  const written = await writeRegistration(tx, parts.versions, {
    body: agent.body,
    identity: {
      actorID: actor.id,
      actorSource: 'kernel',
      clonedFrom: agent.clonedFrom,
      lifetimeID: tx.newID(),
    },
  });

  invariant(written.kind === 'applied', 'a planned agent has a body the schema takes');

  return registeredOutputSchema.parse({
    agentID: written.item.item.id,
    version: written.item.version,
  });
}
