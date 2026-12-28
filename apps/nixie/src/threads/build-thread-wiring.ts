import type { agents } from '@heynixie/agents';
import type { createConversation } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { TaskStarter } from '@heynixie/tasks';
import type { ThreadsOptions, ThreadsService } from '@heynixie/threads';
import type { Actors } from '../start/types.ts';
import { makeActionAccess } from './make-action-access.ts';
import type { CanReadAction } from './make-action-access.ts';
import { makeInboxActor } from './make-inbox-actor.ts';
import { makeMomentAccess } from './make-moment-access.ts';
import type { CanReadMoments } from './make-moment-access.ts';
import { makeProposalAccess } from './make-proposal-access.ts';
import type { MayInspectProposals } from './make-proposal-access.ts';
import { makeReadAgentID } from './make-read-agent-id.ts';
import { makeRecordAccess } from './make-record-access.ts';
import { makeStartedTaskCheck } from './make-started-task-check.ts';
import { makeThreadScope } from './make-thread-scope.ts';
import type { ThreadScope } from './make-thread-scope.ts';
import type { Inboxes } from './types.ts';

type Conversation = ReturnType<typeof createConversation>;

export interface ThreadWiringNeeds {
  readonly actors: Pick<Actors, 'assistant' | 'host' | 'owner'>;

  // Each is built after this, so it is asked for as it is used.
  readonly threads: () => Pick<ThreadsService, 'readRecord' | 'readThread'>;
  readonly conversation: () => Pick<Conversation, 'isInboxID' | 'readInbox' | 'canReadRecord'>;
  readonly tasks: () => {
    readonly readTaskStarter: (wired: WiredRead, taskID: string) => Promise<TaskStarter | null>;
  };
  readonly registry: () => Pick<ReturnType<typeof agents>, 'readAgent' | 'readByActor'>;
}

export interface ThreadWiring {
  readonly actorID: NonNullable<ThreadsOptions['actorID']>;
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;
  readonly canReadAction: CanReadAction;
  readonly canReadMoments: CanReadMoments;
  readonly mayInspectProposals: MayInspectProposals;
  readonly readAgentID: (wired: WiredRead) => Promise<string | null>;
  readonly readScope: (wired: WiredRead, threadID: string) => Promise<ThreadScope>;
}

// What the threads service, the agent registry and the conversation's inboxes need of each other.
export function buildThreadWiring(needs: ThreadWiringNeeds): ThreadWiring {
  const inboxes: Inboxes = {
    isInboxID: (threadID) => needs.conversation().isInboxID(threadID),
    readInbox: (wired, inboxID) => needs.conversation().readInbox(wired, inboxID),
  };

  const readThread: ThreadsService['readThread'] = (wired, threadID) =>
    needs.threads().readThread(wired, threadID);

  const hasStartedTask = makeStartedTaskCheck({
    ...inboxes,
    readThread,
    readTaskStarter: (wired, taskID) => needs.tasks().readTaskStarter(wired, taskID),
  });

  const canReadRecord = makeRecordAccess({
    ...inboxes,
    readThread,
    hasStartedTask,
    canReadRecord: (wired, caller, inboxID) =>
      needs.conversation().canReadRecord(wired, caller, inboxID),
  });

  return {
    actorID: makeInboxActor({
      ...inboxes,
      assistantID: needs.actors.assistant.id,
      readAgent: (wired, agentID) => needs.registry().readAgent(wired, agentID),
    }),
    canReadRecord,
    canReadAction: makeActionAccess({
      hostID: needs.actors.host.id,
      isInboxID: inboxes.isInboxID,
      readInbox: (wired, inboxID) => needs.conversation().readInbox(wired, inboxID),
      canReadRecord,
      probeMessage: async (wired, threadID, messageID) => {
        const found = await needs.threads().readRecord(wired, threadID, { messageID, limit: 1 });

        return found.length > 0;
      },
    }),
    canReadMoments: makeMomentAccess({ ...inboxes, canReadRecord }),
    mayInspectProposals: makeProposalAccess({
      userIDs: [needs.actors.owner.id, needs.actors.host.id],
      hasStartedTask,
    }),
    readAgentID: makeReadAgentID({
      assistantID: needs.actors.assistant.id,
      readByActor: (wired, actorID) => needs.registry().readByActor(wired, actorID),
    }),
    readScope: makeThreadScope(inboxes),
  };
}
