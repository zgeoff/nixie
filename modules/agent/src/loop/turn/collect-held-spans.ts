import type { PastHold } from '@heynixie/kernel';
import type { Outage } from './types.ts';

export interface HeldFacts {
  // The holds on the thread's work that were lifted since the model last read what came.
  readonly holds: readonly PastHold[];

  // When nixie was down while something waited for the thread, or null when it was not.
  readonly outage: Outage | null;

  // A pause of all of nixie holds none of the thread's work.
  readonly runsWhileHeld: boolean;
}

// How long the thread's work was held, oldest first. Two spans that touch read as one, such as a pause
// that began while nixie was down.
export function collectHeldSpans(facts: HeldFacts): readonly Outage[] {
  const held = facts.holds
    .filter((hold) => hold.scope === 'cause' || !facts.runsWhileHeld)
    .map((hold) => ({ fromMs: hold.sinceMs, toMs: hold.untilMs }));

  const spans = [...held, ...(facts.outage === null ? [] : [facts.outage])].toSorted(
    (left, right) => left.fromMs - right.fromMs,
  );

  const joined: Outage[] = [];

  for (const span of spans) {
    const last = joined.at(-1);

    if (last !== undefined && span.fromMs <= last.toMs) {
      joined[joined.length - 1] = { fromMs: last.fromMs, toMs: Math.max(last.toMs, span.toMs) };
    } else {
      joined.push(span);
    }
  }

  return joined;
}
