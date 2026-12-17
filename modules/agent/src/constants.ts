import type { CoreSubjects } from '@heynixie/kernel';

// The subject type of a thread in a cause. No feature owns it; the host lists it as a core type.
export const AGENT_THREAD_TYPE = 'agent.thread';

// The agent's own subject types, which the distribution passes to the host plan unchanged.
export const AGENT_SUBJECTS = {
  namespace: 'agent',
  subjects: ['thread'],
} as const satisfies CoreSubjects;
