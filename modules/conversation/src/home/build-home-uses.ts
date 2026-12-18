import { modelThreads } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { messages } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { ConversationOptions, ConversationScope } from '../types.ts';

export type HomeUses = ReturnType<typeof buildHomeUses>;

// What the conversation names in its uses: the one thread that a model runs, and words for it.
export function buildHomeUses(options: ConversationOptions) {
  return {
    threads: messages({}),
    home: modelThreads<ConversationScope>({
      slots: 1,
      system: options.system,
      ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    }),
  };
}

// Opens the conversation's thread unless it is there.
export async function openHome(tx: WriteTx<ConversationScope>, uses: HomeUses): Promise<void> {
  const known = await uses.threads.readThread(tx.wired, CONVERSATION_THREAD_ID);

  if (known === null) {
    await uses.home.open(tx.wired, {
      id: CONVERSATION_THREAD_ID,
      name: 'The conversation',
      cause: [],
    });
  }
}
