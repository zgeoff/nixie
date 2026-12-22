import { EXPIRY_ACTOR_ID, RESTORE_ACTOR_ID } from './constants.ts';
import type { ErasedBy } from './types.ts';

// What erased an event, from the actor its erasure names. null when no erasure names the event, and
// when a restored store came without the event's key.
export function pickErasedBy(actorID: string | undefined): ErasedBy | null {
  if (actorID === undefined || actorID === RESTORE_ACTOR_ID) {
    return null;
  }

  return actorID === EXPIRY_ACTOR_ID ? 'expiry' : 'forget';
}
