import type { ProviderState } from '../types.ts';
import { pickLastDay } from './pick-last-day.ts';

interface WarningFacts {
  readonly name: string;
  readonly state: ProviderState;
  readonly lastDay: string | null;
  readonly warnDays: number;
}

// What the page and the assistant say of a key that ends soon, or null while its last day is far off.
// A key that ended or was refused has a notice of its own.
export function findKeyWarning(facts: WarningFacts, nowMs: number): string | null {
  if (facts.lastDay === null || facts.state !== 'connected') {
    return null;
  }

  const found = pickLastDay(facts.lastDay, facts.warnDays, nowMs);

  if (nowMs < found.warnsAtMs) {
    return null;
  }

  return found.isPast
    ? `The key of ${facts.name} was due to end on ${facts.lastDay}. Connect a new one.`
    : `The key of ${facts.name} works until ${facts.lastDay}. Connect a new one before then.`;
}
