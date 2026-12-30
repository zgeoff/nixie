import type { RulesRuling } from '../match/pick-ruling.ts';
import { pickRuleText } from './pick-rule-text.ts';
import { pickUnaskedRuling } from './pick-unasked-ruling.ts';
import type { JudgedRead } from './pick-unasked-ruling.ts';
import type { ConsentOptions } from './types.ts';

// The rules' ruling once the agent's places count too. Even a read that never asks needs an allow
// outside them.
export function pickScopedRuling(
  consent: Pick<ConsentOptions, 'neverAsk'>,
  action: JudgedRead,
  standing: RulesRuling,
  outsidePlaces: boolean,
): RulesRuling {
  const unasked = pickUnaskedRuling(consent, action, standing);
  const ruled = outsidePlaces && unasked.kind === 'allow' ? standing : unasked;

  return { ...ruled, text: pickRuleText(ruled, outsidePlaces) };
}
