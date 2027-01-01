import type { CallsOptions } from '@heynixie/calls';
import type { createConversation } from '@heynixie/conversation';
import type { buildNixieAgents } from '../agents/build-nixie-agents.ts';
import type { buildNixieMemory } from '../memory/build-nixie-memory.ts';

interface CallOpeningReads {
  readonly readAgent: ReturnType<typeof buildNixieAgents>['readByActor'];
  readonly readChat: ReturnType<typeof createConversation>['readRecentChat'];
  readonly readMemoryIndex: ReturnType<typeof buildNixieMemory>['readIndexText'];
  readonly scrubText: (text: string) => string;
}

export function makeReadCallOpening(reads: CallOpeningReads): CallsOptions['readOpening'] {
  return async (wired, query) => {
    const profile = await reads.readAgent(wired, query.actorID);

    const canRecall = query.tools.some((tool) => tool.name === 'memory_recall');

    const memoryIndex =
      profile.kind === 'active' && profile.profile.hasMemory
        ? await reads.readMemoryIndex(wired, { id: query.actorID }, canRecall)
        : null;

    const agentID = profile.kind === 'missing' ? null : profile.identity.agentID;

    const chat = await reads.readChat(wired, {
      threadID: query.parentThreadID,
      limit: query.limit,
      agentID,
    });

    return {
      addedInstructions: memoryIndex,
      chat: chat.map((line) => {
        const text = reads.scrubText(line.text);

        return line.who === 'others'
          ? { who: line.who, text, sentBy: line.sentBy }
          : { who: line.who, text };
      }),
    };
  };
}
