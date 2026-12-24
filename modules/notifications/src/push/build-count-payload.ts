import { NOTIFICATIONS_PAGE } from '../constants.ts';
import type { PushPayload } from '../types.ts';

export interface CountFacts {
  readonly count: number;
  readonly isLoud: boolean;

  // The page of each source that something waits on.
  readonly pages: readonly string[];

  // The browser locks, so its screen says that something changed and never how much waits.
  readonly hidesCount: boolean;
  readonly origin: string;
}

// What a push of a count says. Anyone can read it on a locked phone, so it never names what waits.
export function buildCountPayload(facts: CountFacts): PushPayload {
  const [first] = facts.pages;
  const page = facts.pages.length === 1 && first !== undefined ? first : NOTIFICATIONS_PAGE;

  return {
    text: formatCount(facts.count, facts.hidesCount),
    link: new URL(page, facts.origin).href,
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
