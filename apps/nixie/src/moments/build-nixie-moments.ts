import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createMoments } from '@heynixie/moments';
import type { MomentOptions } from '@heynixie/moments';

type NixieMomentNeeds = Omit<MomentOptions, 'conversationThreadID' | 'linksTo' | 'tellsForgets'>;

// Moments of every thread, linked to memories. The conversation hears when the user forgets one.
export function buildNixieMoments(needs: NixieMomentNeeds) {
  return createMoments({
    ...needs,
    conversationThreadID: CONVERSATION_THREAD_ID,
    linksTo: ['memory.item'],
    tellsForgets: true,
  });
}
