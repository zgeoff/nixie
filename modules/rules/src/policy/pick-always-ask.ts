import { isNamed } from './is-named.ts';
import type { ConsentOptions } from './types.ts';

export interface AskedAction {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly actorID: string;
  readonly widensAccess: boolean;
}

// Why an action of anyone but you asks whatever an allow rule says, or null when the rules decide.
export function pickAlwaysAsk(
  consent: Pick<ConsentOptions, 'alwaysAsk' | 'widenByRule' | 'widensAccess'>,
  action: AskedAction,
): string | null {
  const isByRule =
    consent.widensAccess === 'by-rule' ||
    consent.widenByRule.some(
      (entry) => entry.actorID === action.actorID && entry.operations.includes(action.operation),
    );

  if (action.widensAccess && !isByRule) {
    return 'it widens access, so it always asks';
  }

  return isNamed(consent.alwaysAsk, action) ? `${action.operation} always asks` : null;
}
