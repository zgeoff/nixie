import type { RulingReason } from '../types.ts';

// The items that decided a ruling as a stored event keeps them, as IDs and versions alone.
export function toStoredCredits(
  credits: RulingReason['credits'],
): { item: { type: string; id: string }; version: number }[] {
  return credits.map((credit) => ({
    item: { type: credit.item.type, id: credit.item.id },
    version: credit.version,
  }));
}
