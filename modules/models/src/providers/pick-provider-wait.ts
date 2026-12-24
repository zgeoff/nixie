import { match } from 'ts-pattern';
import { REFUSAL_STANDS_MS } from '../constants.ts';
import type { ProviderState } from '../types.ts';

interface WaitFacts {
  readonly state: ProviderState;
  readonly connectedAtMs: number;
  readonly refusedAtMs: number;

  // The last day the key works, as YYYY-MM-DD.
  readonly lastDay: string | null;
}

export interface ProviderWait {
  // Since when it needs the user, or null while it doesn't.
  readonly sinceMs: number | null;

  // When time alone changes the answer, or null when it can't.
  readonly nextAtMs: number | null;
}

// Whether a provider needs the user: it ended, it refused its key, or its last day is near. Nothing
// keeps when a sign-in ended, so that wait counts from its connect, which still tells one from the
// next.
export function pickProviderWait(facts: WaitFacts, nowMs: number): ProviderWait {
  return match(facts.state)
    .returnType<ProviderWait>()
    .with('not-connected', () => ({ sinceMs: null, nextAtMs: null }))
    .with('ended', () => ({ sinceMs: facts.connectedAtMs, nextAtMs: null }))
    .with('key-refused', () => ({
      sinceMs: facts.refusedAtMs,
      nextAtMs: facts.refusedAtMs + REFUSAL_STANDS_MS,
    }))
    .with('connected', () => pickLastDayWait(facts.lastDay, nowMs))
    .exhaustive();
}

const WARNS_BEFORE_MS = 14 * 86_400_000;

function pickLastDayWait(lastDay: string | null, nowMs: number): ProviderWait {
  if (lastDay === null) {
    return { sinceMs: null, nextAtMs: null };
  }

  const warnsAtMs = Date.parse(`${lastDay}T00:00:00Z`) - WARNS_BEFORE_MS;

  return warnsAtMs <= nowMs
    ? { sinceMs: warnsAtMs, nextAtMs: null }
    : { sinceMs: null, nextAtMs: warnsAtMs };
}
