import type { StoredRule } from '../types.ts';

// Whether a rule lets an action run that would otherwise always ask. A rule does only when it names each
// asking effect in full, or says that it covers what widens access, so a rule for everything never does.
export function isLifting(rule: StoredRule, asking: readonly string[]): boolean {
  const body = rule.body;

  if (body === null || body.ruling !== 'allow') {
    return false;
  }

  return (
    body.impact?.widensAccess === true ||
    (asking.length > 0 &&
      asking.every(
        (effect) =>
          body.effects?.includes(effect) === true &&
          body.implicitEffects?.includes(effect) !== true,
      ))
  );
}
