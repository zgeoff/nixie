import type { CallsOptions } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import { readAgentsInstalled } from '../agents/read-agents-installed.ts';
import type { buildNixieMemory } from '../memory/build-nixie-memory.ts';

interface CallOpeningReads {
  readonly readAgent: ReturnType<typeof buildNixieAgents>['readByActor'];
  readonly readChat: ReturnType<typeof createConversation>['readRecentChat'];
  readonly readPinned: ReturnType<typeof buildNixieMemory>['readPinnedContext'];
  readonly readZone: (wired: WiredRead) => Promise<string>;
  readonly newID: () => string;
  readonly scrubText: (text: string) => string;
}

export function makeReadCallOpening(reads: CallOpeningReads): CallsOptions['readOpening'] {
  return async (wired, query) => {
    const profile = readAgentsInstalled(wired) ? await reads.readAgent(wired, query.actorID) : null;

    const pinned =
      profile === null || (profile.kind === 'active' && profile.profile.sharedMemory)
        ? await reads.readPinned(wired, {
            threadID: query.threadID,
            conversationThreadID: CONVERSATION_THREAD_ID,
            zone: await reads.readZone(wired),
            newID: reads.newID,
          })
        : null;

    const agentID =
      profile === null || profile.kind === 'missing' ? null : profile.identity.agentID;

    const chat = await reads.readChat(wired, query.limit, agentID);

    return {
      pinned,
      chat: chat.map((line) => {
        const text = reads.scrubText(line.text);

        return line.who === 'others'
          ? { who: line.who, text, sentBy: line.sentBy }
          : { who: line.who, text };
      }),
    };
  };
}
