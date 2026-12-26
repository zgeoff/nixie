import { match } from 'ts-pattern';
import type { Place } from '../types.ts';

// The one text of a place, which nixie keeps and compares.
export function formatPlace(place: Place): string {
  return match(place)
    .with({ kind: 'site' }, (site) => (site.hasSubdomains ? `*.${site.host}` : site.host))
    .with({ kind: 'mail-domain' }, (mail) =>
      mail.hasSubdomains ? `@*.${mail.host}` : `@${mail.host}`,
    )
    .with({ kind: 'address' }, (entry) => entry.address)
    .with({ kind: 'number' }, (entry) => entry.number)
    .exhaustive();
}
