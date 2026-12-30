import type { RulesRuling } from '../match/pick-ruling.ts';

const OUTSIDE_PLACES = "it reaches outside the agent's places";

export function pickRuleText(ruled: RulesRuling, outsidePlaces: boolean): string {
  return outsidePlaces && ruled.kind === 'ask' && ruled.credits.length === 0
    ? OUTSIDE_PLACES
    : ruled.text;
}
