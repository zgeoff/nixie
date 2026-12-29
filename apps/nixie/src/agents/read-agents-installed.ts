import type { Policy } from '@heynixie/kernel';

type Wired = Parameters<Policy>[0];

// A distribution may leave the agents feature out, and none of its ports can run then.
export function readAgentsInstalled(wired: Pick<Wired, 'readInstalled'>): boolean {
  return wired.readInstalled().subjectTypes.has('agents.agent');
}
