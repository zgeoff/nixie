import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import { createMoments } from '@heynixie/moments';
import type { MomentOptions } from '@heynixie/moments';

interface NixieMomentNeeds extends Omit<
  MomentOptions,
  'conversationThreadID' | 'linksTo' | 'messageReference'
> {
  readonly ordinary: ReturnType<typeof createConversation>['ordinary'];
}

// Moments of every thread, linked to memories. The conversation hears of a moment that was forgotten.
export function buildNixieMoments(needs: NixieMomentNeeds) {
  const { ordinary, ...options } = needs;

  return createMoments({
    ...options,
    conversationThreadID: CONVERSATION_THREAD_ID,
    linksTo: ['memory.item'],
    ...(ordinary === undefined
      ? {}
      : {
          messageReference: {
            type: ordinary.recordLookup.messageType,
            readSeq: ordinary.readInboxMessageSeq,
          },
        }),
  });
}
