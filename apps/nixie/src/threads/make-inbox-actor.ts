import type { AgentRead } from '@heynixie/agents';
import type { WiredRead } from '@heynixie/kernel';
import type { ThreadsOptions } from '@heynixie/threads';
import type { Inboxes } from './types.ts';

export interface InboxActorNeeds extends Inboxes {
  readonly assistantID: string;
  readonly readAgent: (wired: WiredRead, agentID: string) => Promise<AgentRead>;
}

// Whose actor each thread's step acts as. An inbox acts as its own agent's actor, or as nobody when
// the inbox or the agent can't be resolved, and every other thread as the assistant.
export function makeInboxActor(needs: InboxActorNeeds): Exclude<ThreadsOptions['actorID'], string> {
  return async (wired, threadID) => {
    if (!needs.isInboxID(threadID)) {
      return needs.assistantID;
    }

    const inbox = await needs.readInbox(wired, threadID);

    if (inbox === null) {
      return null;
    }

    const agent = await needs.readAgent(wired, inbox.agentID);

    return agent.kind === 'active' ? agent.identity.actor.id : null;
  };
}
