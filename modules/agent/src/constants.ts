import type { CoreSubjects } from '@heynixie/kernel';

// The subject type of a thread in a cause. The threads service owns it. A host without that
// service lists it as a core type.
export const AGENT_THREAD_TYPE = 'threads.thread';

// The agent's own subject types, which the distribution passes to the host plan unchanged.
export const AGENT_SUBJECTS = {
  namespace: 'threads',
  subjects: ['thread'],
} as const satisfies CoreSubjects;
