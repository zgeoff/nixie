import type { AgentOptions } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';

// Names the conversation, and each task's thread by its task. The agent names any other by its short ID.
export function makeThreadNames(
  readTaskName: (wired: WiredRead, threadID: string) => Promise<string | null>,
): NonNullable<AgentOptions<never>['readThreadNames']> {
  return async (wired, threadID) => {
    if (threadID === CONVERSATION_THREAD_ID) {
      return { other: 'the conversation' };
    }

    const taskName = await readTaskName(wired, threadID);

    return taskName === null ? null : { other: `"${taskName}"` };
  };
}
