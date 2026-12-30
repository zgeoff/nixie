import type { AgentOptions } from '@heynixie/agent';
import { isCallThreadID } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';

type ReadNames = NonNullable<AgentOptions<never>['readThreadNames']>;

export function readSpecialThreadName(
  _wired: Parameters<ReadNames>[0],
  threadID: string,
): ReturnType<ReadNames> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return Promise.resolve({ other: 'the conversation' });
  }

  const name = isCallThreadID(threadID) ? { other: 'a call' } : null;

  return Promise.resolve(name);
}
