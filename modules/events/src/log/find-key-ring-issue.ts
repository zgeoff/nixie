import { match } from 'ts-pattern';
import type { KeyRingCheck } from '../types.ts';

// A write under another root key would seal content the bound key can never open, so every write
// path refuses unless the check matched.
export function findKeyRingIssue(check: KeyRingCheck): string | null {
  return match(check)
    .with({ kind: 'unbound' }, () => 'bind the key ring before the first write')
    .with({ kind: 'mismatched' }, () => 'the key ring is not the one this log was bound to')
    .with({ kind: 'matched' }, () => null)
    .exhaustive();
}
