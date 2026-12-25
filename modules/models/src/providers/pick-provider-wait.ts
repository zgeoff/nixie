import { match } from 'ts-pattern';
import { REFUSAL_STANDS_MS } from '../constants.ts';
import type { ProviderState } from '../types.ts';
import { pickLastDay } from './pick-last-day.ts';

interface WaitFacts {
  readonly state: ProviderState;
  readonly connectedAtMs: number;
  readonly refusedAtMs: number;

  // When the provider reached its cap, or null while it is at none.
  readonly cappedAtMs: number | null;

  // The last day the key works, as YYYY-MM-DD.
  readonly lastDay: string | null;
  readonly warnDays: number;
}

export interface ProviderWait {
  // Since when it needs the user, or null while it doesn't.
  readonly sinceMs: number | null;

  // When time alone changes the answer, or null when it can't.
  readonly nextAtMs: number | null;

  // urgent for a cap, which stops the assistant.
  readonly level: 'alert' | 'urgent';
}

// Whether a provider needs the user: it ended, it refused its key, it is at its cap, or its last day is near. Nothing
// keeps when a sign-in ended, so that wait counts from its connect, which still tells one from the
// next.
export function pickProviderWait(facts: WaitFacts, nowMs: number): ProviderWait {
  return match(facts.state)
    .returnType<ProviderWait>()
    .with('not-connected', () => ({ sinceMs: null, nextAtMs: null, level: 'alert' }))
    .with('ended', () => ({ sinceMs: facts.connectedAtMs, nextAtMs: null, level: 'alert' }))
    .with('key-refused', () => ({
      sinceMs: facts.refusedAtMs,
      nextAtMs: facts.refusedAtMs + REFUSAL_STANDS_MS,
      level: 'alert',
    }))
    .with('connected', () =>
      facts.cappedAtMs === null
        ? pickLastDayWait(facts, nowMs)
        : { sinceMs: facts.cappedAtMs, nextAtMs: null, level: 'urgent' },
    )
    .exhaustive();
}

function pickLastDayWait(
  facts: Pick<WaitFacts, 'lastDay' | 'warnDays'>,
  nowMs: number,
): ProviderWait {
  if (facts.lastDay === null) {
    return { sinceMs: null, nextAtMs: null, level: 'alert' };
  }

  const warnsAtMs = pickLastDay(facts.lastDay, facts.warnDays, nowMs).warnsAtMs;

  return warnsAtMs <= nowMs
    ? { sinceMs: warnsAtMs, nextAtMs: null, level: 'alert' }
    : { sinceMs: null, nextAtMs: warnsAtMs, level: 'alert' };
}
