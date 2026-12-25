import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createMoments } from '@heynixie/moments';
import type { MomentOptions } from '@heynixie/moments';

type NixieMomentNeeds = Omit<MomentOptions, 'conversationThreadID' | 'linksTo'>;

// Moments of every thread, linked to memories.
export function buildNixieMoments(needs: NixieMomentNeeds) {
  return createMoments({
    ...needs,
    conversationThreadID: CONVERSATION_THREAD_ID,
    linksTo: ['memory.item'],
  });
}
