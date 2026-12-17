import type { KeyRingCheck } from '../types.ts';

// A write under another root key would seal content the bound key can never open, so every write
// path refuses unless the check matched.
export function findKeyRingIssue(check: KeyRingCheck): string | undefined {
  if (check.kind === 'unbound') {
    return 'bind the key ring before the first write';
  }

  if (check.kind === 'mismatched') {
    return 'the key ring is not the one this log was bound to';
  }

  return undefined;
}
