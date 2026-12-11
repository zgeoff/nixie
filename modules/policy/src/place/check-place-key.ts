import { isPublicSuffix } from './is-public-suffix';
import type { PlaceAddedBy, PlaceKey, PlaceLevel } from './types';

export type PlaceKeyFault = 'raw_key' | 'public_suffix' | 'trust_not_allowed';

// The faults every writer of an entry refuses: a key that names a whole public suffix with
// subdomains, a raw key that only a migrated contact holds, a mail domain at act, and a site or
// mail domain at self, other than a site that nixie names as its own.
export function checkPlaceKey(
  key: PlaceKey,
  level: PlaceLevel,
  addedBy: PlaceAddedBy,
): PlaceKeyFault | null {
  if (key.kind === 'raw') {
    return 'raw_key';
  }

  if (
    (key.kind === 'site' || key.kind === 'mail_domain') &&
    key.subdomains &&
    isPublicSuffix(key.domain)
  ) {
    return 'public_suffix';
  }

  if (key.kind === 'mail_domain' && (level === 'act' || level === 'self')) {
    return 'trust_not_allowed';
  }

  // nixie's own site is a self place, but a site you add never is: self holds only your own
  // addresses, numbers and handles
  if (key.kind === 'site' && level === 'self' && addedBy !== 'nixie_own') {
    return 'trust_not_allowed';
  }

  return addedBy === 'seed' && isPersonalKey(key) ? 'trust_not_allowed' : null;
}

// An address, phone or handle place never comes from the definitions repo.
function isPersonalKey(key: PlaceKey): boolean {
  return key.kind === 'address' || key.kind === 'phone' || key.kind === 'handle';
}
