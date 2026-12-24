import type { RulesRuling } from '../match/pick-ruling.ts';
import { isDenyUnchecked } from './is-deny-unchecked.ts';
import type { ConsentOptions } from './types.ts';

// The rules' ruling, with no ask left in it for an operation that never asks: a deny refuses it, and so
// does one that can't be checked. Anything else lets it run and credits no rule, because none decided.
export function pickUnaskedRuling(
  consent: Pick<ConsentOptions, 'neverAsk'>,
  operation: string,
  ruled: RulesRuling,
): RulesRuling {
  if (ruled.kind !== 'ask' || !consent.neverAsk.includes(operation)) {
    return ruled;
  }

  if (isDenyUnchecked(ruled)) {
    return { ...ruled, kind: 'deny' };
  }

  return {
    kind: 'allow',
    text: `nixie never asks before ${operation}, and no rule refuses it`,
    credits: [],
  };
}
