import type { Actor } from '../types.ts';

const SYSTEM_PREFIX = 'system/';

export function systemActor(feature: string): Actor {
  return { id: `${SYSTEM_PREFIX}${feature}`, label: feature };
}

// Whether the ID is one that systemActor makes, which nothing installs or looks up.
export function isSystemActorID(actorID: string): boolean {
  return actorID.startsWith(SYSTEM_PREFIX);
}
