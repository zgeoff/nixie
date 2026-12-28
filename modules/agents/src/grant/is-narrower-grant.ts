import type { AgentBody } from '../schema/agent-body-schema.ts';

type StoredGrant = Pick<AgentBody, 'sharedMemory' | 'operations'>;

// Whether the next grant takes away anything that the current one gives, even if it adds something
// else.
export function isNarrowerGrant(current: StoredGrant, next: StoredGrant): boolean {
  const kept = new Set(next.operations);

  return (
    (current.sharedMemory && !next.sharedMemory) ||
    current.operations.some((operation) => !kept.has(operation))
  );
}
