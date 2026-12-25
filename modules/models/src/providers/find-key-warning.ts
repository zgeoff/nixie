import type { ProviderState } from '../types.ts';

const DAY_MS = 86_400_000;

interface WarningFacts {
  readonly name: string;
  readonly state: ProviderState;
  readonly lastDay: string | null;
  readonly warnDays: number;
}

// What the assistant hears of a key that ends soon, or null while its last day is far off.
// A key that ended or was refused stops the turn, which says so itself.
export function findKeyWarning(facts: WarningFacts, nowMs: number): string | null {
  if (facts.lastDay === null || facts.state !== 'connected') {
    return null;
  }

  // The key works through its last day, in UTC.
  const startMs = Date.parse(`${facts.lastDay}T00:00:00Z`);

  if (nowMs < startMs - facts.warnDays * DAY_MS) {
    return null;
  }

  return nowMs >= startMs + DAY_MS
    ? `The key of ${facts.name} was due to end on ${facts.lastDay}. Connect a new one.`
    : `The key of ${facts.name} works until ${facts.lastDay}. Connect a new one before then.`;
}
