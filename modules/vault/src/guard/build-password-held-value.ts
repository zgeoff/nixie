import type { GuardedValue } from '@heynixie/egress/credential';
import { buildVaultMarker } from './build-vault-marker';

// The password that a fill typed for an entry, which a scrub cuts even after the entry changed
export function buildPasswordHeldValue(account: string, password: string): GuardedValue {
  return { value: password, kind: 'text', marker: buildVaultMarker('password', account) };
}
