import type { Refused } from '../entry/vault-refusal.ts';

// The target of a call whose check found one. It throws when that went since, which ends the call.
export function requireTarget<Target extends { readonly kind: 'found' }>(
  target: Refused | Target,
): Target {
  if (target.kind === 'refused') {
    throw new Error(target.refusal.message);
  }

  return target;
}
