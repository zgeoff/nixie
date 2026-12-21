import type { When } from '../types.ts';
import type { Offer } from './collect-triggers.ts';
import type { Refused } from './types.ts';

// Why a wait for when is refused, or null: a trigger the waiter may not wait for, which the reason
// never names, or a match the trigger can't read, with what is wrong in it.
export function findWhenRefusal(
  when: When,
  allowed: readonly string[],
  offers: ReadonlyMap<string, Offer>,
): Refused | null {
  const offer = allowed.includes(when.on) ? offers.get(when.on) : undefined;

  if (offer === undefined) {
    return {
      kind: 'refused',
      path: 'on',
      reason:
        allowed.length === 0
          ? 'There is nothing to wait for.'
          : `That is nothing you can wait for. Wait for one of ${allowed.join(', ')}.`,
    };
  }

  const parsed = offer.trigger.match.safeParse(when.match);

  if (parsed.success) {
    return null;
  }

  const issues = parsed.error.issues.map((issue) =>
    [issue.path.map(String).join('.'), issue.message].filter((part) => part !== '').join(' '),
  );

  // Worded from the parse alone: a JSON Schema of the match throws on schemas a trigger may offer,
  // such as z.custom or two fields that share a schema ID.
  return {
    kind: 'refused',
    path: 'match',
    reason: `${when.on} can't match that: ${issues.join('; ')}.`,
  };
}
