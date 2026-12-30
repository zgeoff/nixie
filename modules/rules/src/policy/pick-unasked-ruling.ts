import type { RulesRuling } from '../match/pick-ruling.ts';
import type { RuledAction, StoredRule } from '../types.ts';
import { isDenyUnchecked } from './is-deny-unchecked.ts';
import type { ConsentOptions } from './types.ts';

export interface JudgedRead {
  readonly operation: string;
  readonly impact: Pick<RuledAction['impact'], 'changesData' | 'widensAccess'>;
}

// The rules' ruling, with no ask left in it for a read that never asks: a deny refuses it, and so does
// one that can't be checked. Anything else lets it run and credits no rule, because none decided. An
// action that changes data or widens access keeps its ask, whatever the list says.
export function pickUnaskedRuling(
  consent: Pick<ConsentOptions, 'neverAsk'>,
  action: JudgedRead,
  ruled: RulesRuling,
): RulesRuling {
  const operation = action.operation;
  const isRead = !action.impact.changesData && !action.impact.widensAccess;

  if (ruled.kind !== 'ask' || !isRead || !consent.neverAsk.includes(operation)) {
    return ruled;
  }

  if (isDenyUnchecked(ruled)) {
    const denies = ruled.credits.filter((rule) => rule.body?.ruling === 'deny');

    return {
      kind: 'deny',
      text: denies.map((rule) => renderUncheckedDeny(rule, operation)).join('; '),
      credits: denies,
      ...(ruled.conditionErrors === undefined ? {} : { conditionErrors: ruled.conditionErrors }),
    };
  }

  return {
    kind: 'allow',
    text: `nixie never asks before ${operation}, and no rule refuses it`,
    credits: [],
  };
}

function renderUncheckedDeny(rule: StoredRule, operation: string): string {
  const sentence = `the rule ${rule.body?.name} may refuse ${operation}, and can't be checked`;

  return rule.body?.note === undefined ? sentence : `${sentence} (${rule.body.note})`;
}
