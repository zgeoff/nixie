import type { SubjectRef } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from './constants.ts';

export function toThreadRef(threadID: string): SubjectRef {
  return { type: AGENT_THREAD_TYPE, id: threadID };
}
