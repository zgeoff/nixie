import type { KnownTriggers } from './collect-triggers.ts';
import type { When } from './types.ts';

// What someone waits for in words, or null while nothing offers it or the match no longer fits.
export function formatWhen(
  known: Pick<KnownTriggers, 'offers'>,
  when: When,
  zone: string,
): string | null {
  const trigger = known.offers.get(when.on)?.trigger;
  const matched = trigger?.match.safeParse(when.match);

  if (trigger === undefined || matched?.success !== true) {
    return null;
  }

  const match: unknown = matched.data;

  return trigger.formatMatch?.(match, zone) ?? trigger.description;
}
