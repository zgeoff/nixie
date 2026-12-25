import { APPROVALS_PAGE } from '../constants.ts';
import type { PushPayload } from '../types.ts';

export interface CountFacts {
  readonly count: number;
  readonly isLoud: boolean;

  // The browser locks, so its screen says that something changed and never how much waits.
  readonly hidesCount: boolean;
  readonly origin: string;
}

// What a push of a count says. Anyone can read it on a locked phone, so it never names what waits.
export function buildCountPayload(facts: CountFacts): PushPayload {
  return {
    text: formatCount(facts.count, facts.hidesCount),
    link: new URL(APPROVALS_PAGE, facts.origin).href,
    isLoud: facts.isLoud,
  };
}

function formatCount(count: number, hidesCount: boolean): string {
  if (count === 0) {
    return 'Nothing waits for you now.';
  }

  if (hidesCount) {
    return 'Open nixie for an update.';
  }

  return count === 1 ? 'nixie has 1 thing for you.' : `nixie has ${String(count)} things for you.`;
}
