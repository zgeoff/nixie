import type { RulesRuling } from '../match/pick-ruling.ts';
import { isLifting } from './is-lifting.ts';
import type { ConsentOptions } from './types.ts';

export interface AskedAction {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly actorID: string;
  readonly widensAccess: boolean;
}

// Why an action of anyone but you asks whatever an allow rule says, or null when the rules decide. They
// also decide when one of the allow rules that matched it lifts the question.
export function pickAlwaysAsk(
  consent: Pick<ConsentOptions, 'alwaysAsk' | 'widenByRule' | 'widensAccess' | 'you'>,
  action: AskedAction,
  ruled: Pick<RulesRuling, 'kind' | 'credits'>,
): string | null {
  const isByRule =
    consent.widensAccess === 'by-rule' ||
    consent.widenByRule.some(
      (entry) => entry.actorID === action.actorID && entry.operations.includes(action.operation),
    );

  const isWidening = action.widensAccess && !isByRule;

  const named = [action.operation, ...action.effects].filter((name) =>
    consent.alwaysAsk.some((listed) => listed === name),
  );

  if (named.length === 0 && !isWidening) {
    return null;
  }

  // widening is a fact of the whole action, so a rule has to name every effect of it
  const asking = isWidening ? [...named, ...action.effects] : named;

  if (ruled.kind === 'allow' && ruled.credits.some((rule) => isLifting(consent, rule, asking))) {
    return null;
  }

  return isWidening ? 'it widens access, so it always asks' : formatListed(action.operation, named);
}

// The operation when it is listed itself. An effect alone asks only where it applies, so the reason
// names it, and never says that the operation always asks.
function formatListed(operation: string, named: readonly string[]): string {
  if (named.includes(operation)) {
    return `${operation} always asks`;
  }

  return `${named.join(', ')} always ${named.length === 1 ? 'asks' : 'ask'}`;
}
