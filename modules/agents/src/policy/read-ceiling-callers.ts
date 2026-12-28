import type { PolicyInput } from '@heynixie/kernel';
import { readAgent } from '../state/read-agent.ts';
import type { AgentReadParts } from '../state/read-agents.ts';
import type { AgentsReadTx } from '../state/types.ts';

export type CeilingCaller = Pick<PolicyInput, 'actor' | 'cause'>;

// Whose asks and denies also limit the action: the installed assistant's, for an agent that the
// registry added, judged without the subject that all of the agent's work shares. Empty for every
// other actor, and null for an agent that can't act, so that nothing it asks for runs.
export async function readCeilingCallers(
  tx: AgentsReadTx,
  parts: AgentReadParts,
  asked: CeilingCaller,
): Promise<readonly CeilingCaller[] | null> {
  const stored = await readAgent(tx, parts, { kind: 'actor', actorID: asked.actor.id });

  const read = stored?.read;

  if (read === undefined || read.kind === 'missing' || read.identity.isOriginal) {
    return [];
  }

  if (read.kind !== 'active') {
    return null;
  }

  const lifetime = read.identity.lifetime;

  const cause = asked.cause.filter(
    (subject) => subject.type !== lifetime?.type || subject.id !== lifetime.id,
  );

  return [{ actor: parts.options.originalActor, cause }];
}
