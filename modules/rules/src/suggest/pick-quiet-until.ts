import type { StoredSuggestion } from './types.ts';

// When the quiet that alike suggestions left ends, or null for none. Only one you rejected or let lapse
// starts a quiet.
export function pickQuietUntil(
  alike: readonly Pick<StoredSuggestion, 'ended'>[],
  quietMs: number,
): number | null {
  const ends = alike.flatMap((one) =>
    one.ended?.how === 'rejected' || one.ended?.how === 'expired' ? [one.ended.atMs + quietMs] : [],
  );

  return ends.length === 0 ? null : Math.max(...ends);
}
