import type { ModelRequest } from '@heynixie/agent';

// Picks a scripted reply for the requests of one task alone, or with null for the conversation's.
export function buildOldTaskMatcher(
  taskName: string | null,
): (request: Pick<ModelRequest, 'system'>) => boolean {
  return (request) =>
    taskName === null
      ? !/You are "[^"]+", a task/u.test(request.system)
      : request.system.includes(`You are "${taskName}", a task`);
}
