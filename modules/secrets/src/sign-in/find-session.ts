import type { BeginTx } from './types.ts';

// The session that a sign-in belongs to: the one that approved the action, for an action that waited
// on a card, or else the one that asked. Null when no browser of yours did either.
export function findSession(
  action: Pick<BeginTx['action'], 'approvedBy' | 'cause'>,
  sessionType: string,
): string | null {
  const from = action.approvedBy ?? action.cause;

  return from.find((subject) => subject.type === sessionType)?.id ?? null;
}
