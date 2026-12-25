import type { StoredRule } from '../types.ts';
import type { ConsentOptions } from './types.ts';

// Whether a rule lets an action run that would otherwise always ask. Only a rule that you were the last to
// write, edit or restore does, and only when it names each asking effect in full, or says that it covers
// what widens access.
export function isLifting(
  consent: Pick<ConsentOptions, 'you'>,
  rule: StoredRule,
  asking: readonly string[],
): boolean {
  const body = rule.body;

  if (rule.writerID !== consent.you || body === null || body.ruling !== 'allow') {
    return false;
  }

  return (
    body.impact?.widensAccess === true ||
    (asking.length > 0 && asking.every((effect) => body.effects?.includes(effect) === true))
  );
}
