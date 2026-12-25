import { refuseVault } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import type { PasswordRules } from './build-fill-inputs.ts';

const SHORTEST = 8;
const LONGEST = 64;

// Null for rules that nixie can make a password within.
export function findBadRules(rules: PasswordRules | undefined): Refused | null {
  const maxLength = rules?.maxLength ?? LONGEST;

  return maxLength < SHORTEST || maxLength > LONGEST
    ? refuseVault(
        'bad-rules',
        `passwordRules.maxLength must be from ${String(SHORTEST)} to ${String(LONGEST)}, so nothing was changed.`,
      )
    : null;
}
