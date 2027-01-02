import type { RuleBody } from '../types.ts';

// An upgrade can list an effect that the user only allowed through a wildcard.
export function isEffectExplicit(body: RuleBody, effect: string): boolean {
  return body.effects?.includes(effect) === true && body.implicitEffects?.includes(effect) !== true;
}
