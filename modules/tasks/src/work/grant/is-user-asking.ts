import type { ActionOrigin } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { TaskParts } from '../types.ts';

// Whether an action is the user's own, on a page, and no thread asked for it.
export function isUserAsking(
  options: Pick<TaskParts['options'], 'isOwner'>,
  action: Pick<ActionOrigin, 'actor' | 'cause'>,
): boolean {
  return options.isOwner(action.actor) && findAskingThread(action.cause) === null;
}
