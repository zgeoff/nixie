import type { PlaceKey } from './types';

// Whether every destination that one key covers is covered by the other.
export function isKeyInside(narrow: PlaceKey, broad: PlaceKey): boolean {
  if (broad.kind === 'site') {
    return narrow.kind === 'site' && isDomainInside(narrow, broad);
  }

  if (broad.kind === 'mail_domain') {
    if (narrow.kind === 'mail_domain') {
      return isDomainInside(narrow, broad);
    }

    return (
      narrow.kind === 'address' &&
      isDomainInside(
        { domain: narrow.address.slice(narrow.address.lastIndexOf('@') + 1), subdomains: false },
        broad,
      )
    );
  }

  return false;
}

interface DomainKey {
  readonly domain: string;
  readonly subdomains: boolean;
}

function isDomainInside(narrow: DomainKey, broad: DomainKey): boolean {
  if (narrow.domain === broad.domain) {
    return broad.subdomains || !narrow.subdomains;
  }

  return broad.subdomains && narrow.domain.endsWith(`.${broad.domain}`);
}
