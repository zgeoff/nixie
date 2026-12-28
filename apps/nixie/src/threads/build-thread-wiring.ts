import type { agents } from '@heynixie/agents';
import type { createConversation } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { ThreadsOptions } from '@heynixie/threads';
import { makeInboxActor } from './make-inbox-actor.ts';
import { makeReadAgentID } from './make-read-agent-id.ts';
import { makeRecordAccess } from './make-record-access.ts';
import { makeThreadScope } from './make-thread-scope.ts';
import type { ThreadScope } from './make-thread-scope.ts';
import type { Inboxes } from './types.ts';

type Conversation = ReturnType<typeof createConversation>;

export interface ThreadWiringNeeds {
  readonly assistantID: string;

  // Both are built after the service that runs threads, so each is asked for as it is used.
  readonly conversation: () => Pick<Conversation, 'isInboxID' | 'readInbox' | 'canReadRecord'>;
  readonly registry: () => Pick<ReturnType<typeof agents>, 'readAgent' | 'readByActor'>;
}

export interface ThreadWiring {
  readonly actorID: NonNullable<ThreadsOptions['actorID']>;
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;
  readonly readAgentID: (wired: WiredRead) => Promise<string | null>;
  readonly readScope: (wired: WiredRead, threadID: string) => Promise<ThreadScope>;
}

// What the threads service, the agent registry and the conversation's inboxes need of each other.
export function buildThreadWiring(needs: ThreadWiringNeeds): ThreadWiring {
  const inboxes: Inboxes = {
    isInboxID: (threadID) => needs.conversation().isInboxID(threadID),
    readInbox: (wired, inboxID) => needs.conversation().readInbox(wired, inboxID),
  };

  return {
    actorID: makeInboxActor({
      ...inboxes,
      assistantID: needs.assistantID,
      readAgent: (wired, agentID) => needs.registry().readAgent(wired, agentID),
    }),
    canReadRecord: makeRecordAccess({
      ...inboxes,
      canReadRecord: (wired, caller, inboxID) =>
        needs.conversation().canReadRecord(wired, caller, inboxID),
    }),
    readAgentID: makeReadAgentID({
      assistantID: needs.assistantID,
      readByActor: (wired, actorID) => needs.registry().readByActor(wired, actorID),
    }),
    readScope: makeThreadScope(inboxes),
  };
}
