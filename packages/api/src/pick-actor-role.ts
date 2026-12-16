import type { Actor } from '@heynixie/core';

// The role a client shows for an actor ID. A system actor's ID starts with system/.
export function pickActorRole(actorID: string, actors: readonly Actor[]) {
  if (actorID.startsWith('system/')) {
    return 'system' as const;
  }

  const role = actors.find((actor) => actor.actorID === actorID)?.role;

  return role === 'owner' || role === 'assistant' ? role : ('unknown' as const);
}
