import type { Callers } from '../types.ts';
import { FEATURE_ACTOR_PREFIX } from './constants.ts';

// The actor ID of the caller that a tested action names: an agent ID, a name that system takes, or you.
// null for one that nothing has.
export function findAskedActor(askedBy: string, you: string, callers: Callers): string | null {
  if (askedBy === 'you') {
    return you;
  }

  const agent = callers.agents.find((one) => one.id === askedBy || one.agentID === askedBy);
  const caller = callers.system.find((one) => one.name === askedBy);

  if (agent !== undefined || caller !== undefined) {
    return agent?.actorID ?? caller?.actorID ?? null;
  }

  return askedBy.startsWith(FEATURE_ACTOR_PREFIX) ? askedBy : null;
}
