import type { SubjectRef } from '../core-tier/types.ts';

export function withActorLifetime(
  actorID: string,
  cause: readonly SubjectRef[],
): readonly SubjectRef[] {
  return [...cause, { type: 'kernel.actor', id: actorID }];
}
