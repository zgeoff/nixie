import type { GuardedPart } from './collect-guarded-secrets';

// The text that stands where a mask hid a vault secret, naming the entry's short ID and what was
// hidden, such as `[vault password removed: A3]`
export function buildVaultMarker(part: GuardedPart, account: string): string {
  return `[vault ${part} removed: ${account}]`;
}
