import type { ActionOrigin } from '@heynixie/kernel';
import { findOwningThread } from '../state/find-owning-thread.ts';
import type { HeldFile } from './create-held-files.ts';

// Whether the action does the work that sent the upload. Work in a thread is told apart by its owning
// thread: an actor's lifetime and a grant are in the cause of other work too. An upload from outside
// any thread, such as one a session sent, needs every subject of its cause.
export function isOwnUpload(
  held: HeldFile | undefined,
  action: Pick<ActionOrigin, 'actor' | 'cause'>,
  threadType: string,
): boolean {
  const from = held?.isUpload === true && held.isStored ? held.action : null;

  if (from === null || from.actor.id !== action.actor.id) {
    return false;
  }

  const threadID = findOwningThread(from.cause, threadType);

  if (threadID !== null) {
    return threadID === findOwningThread(action.cause, threadType);
  }

  return from.cause.every((subject) =>
    action.cause.some((own) => own.type === subject.type && own.id === subject.id),
  );
}
