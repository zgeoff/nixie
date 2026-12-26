import { isSameAccount } from './is-same-account.ts';
import type { GrantName, KeptGrants } from './types.ts';

// Whether the provider is still being told that a sign-in to this account ended.
export function isAccountLeaving(grants: KeptGrants, grant: GrantName): boolean {
  return grants.removing.some((ref) => isSameAccount(grants.sites.get(ref), grant));
}
