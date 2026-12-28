import type { Actor, PolicyInput } from '@heynixie/kernel';
import type { AgentReadParts } from '../state/read-agents.ts';
import { readDoneFor } from '../state/read-done-for.ts';
import type { AgentsReadTx } from '../state/types.ts';

export interface DelegatedWork {
  readonly actor: Pick<Actor, 'id'>;
  readonly cause: PolicyInput['cause'];
}

// Each agent that another actor does the work for, with the work's cause, so the rules judge it
// under the agent too. The assistant's allow rules then never stand in for one the agent lacks.
export async function readDelegators(
  tx: AgentsReadTx,
  parts: AgentReadParts,
  asked: DelegatedWork,
): Promise<readonly Pick<PolicyInput, 'actor' | 'cause'>[]> {
  const doneFor = await readDoneFor(tx, parts, asked.cause);

  return doneFor.flatMap((stored) => {
    const read = stored.read;

    return read.kind === 'missing' || read.identity.actor.id === asked.actor.id
      ? []
      : [{ actor: read.identity.actor, cause: asked.cause }];
  });
}
