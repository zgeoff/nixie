import type { RuleBody } from '../types.ts';

// The caller only sees the list. Editing a note or another effect gives no new consent.
export function keepImplicitEffects(held: RuleBody | null | undefined, edited: RuleBody): RuleBody {
  const kept = held?.implicitEffects?.filter((effect) => edited.effects?.includes(effect) === true);

  return kept === undefined || kept.length === 0 ? edited : { ...edited, implicitEffects: kept };
}
