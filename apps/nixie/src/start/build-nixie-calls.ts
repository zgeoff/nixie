import { createCalls } from '@heynixie/calls';
import type { CallsOptions } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { createGrokVoice } from '@heynixie/speech-xai';

// Calls in a browser, which Grok Voice speaks on once you paste a key for it.
export function buildNixieCalls(
  options: Omit<CallsOptions, 'conversationThreadID' | 'pickSessionID' | 'speech'>,
) {
  return createCalls({
    ...options,
    speech: createGrokVoice({ clock: options.clock }),
    conversationThreadID: CONVERSATION_THREAD_ID,
    pickSessionID: (cause) => cause.find((one) => one.type === SESSION_SUBJECT_TYPE)?.id ?? null,
  });
}
