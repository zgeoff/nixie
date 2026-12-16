import type { Hold } from '../types.ts';

// Whether approving the card would change anything. A feature marks a card it drew for a call that
// can no longer act, such as a forget of a note that moved on, with canApprove false.
export function canApproveCard(card: NonNullable<Hold['card']>): boolean {
  return card.canApprove !== false;
}
