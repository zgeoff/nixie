import type { ActionOrigin } from '@heynixie/kernel';
import type { MomentReader } from '../types.ts';

export function toMomentReader(action: ActionOrigin): MomentReader {
  return { actorID: action.actor.id, cause: action.cause };
}
