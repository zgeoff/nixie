import { AGENT_THREAD_TYPE } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../constants.ts';

// A notice goes to the conversation only when its action acted for the conversation's thread.
export function pickNoticeThread(cause: readonly SubjectRef[]): string | null {
  const isOurs = cause.some(
    (subject) => subject.type === AGENT_THREAD_TYPE && subject.id === CONVERSATION_THREAD_ID,
  );

  return isOurs ? CONVERSATION_THREAD_ID : null;
}
