import type { ActionOrigin } from '@heynixie/kernel';
import type { HeldFile } from './create-held-files.ts';

// Whether the action comes from where the upload did: the same actor, and the same cause when the
// upload had one, such as the session that sent it.
export function isOwnUpload(
  held: HeldFile | undefined,
  action: Pick<ActionOrigin, 'actor' | 'cause'>,
): boolean {
  const from = held?.isUpload === true && held.isStored ? held.action : null;

  if (from === null || from.actor.id !== action.actor.id) {
    return false;
  }

  return (
    from.cause.length === 0 ||
    from.cause.some((subject) =>
      action.cause.some((own) => own.type === subject.type && own.id === subject.id),
    )
  );
}
