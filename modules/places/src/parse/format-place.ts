import { match } from 'ts-pattern';
import type { Place } from '../types.ts';
import { dropWWW } from './drop-www.ts';

// The one text of a place, which nixie keeps and compares. parsePlace reads it back as the same place.
export function formatPlace(place: Place): string {
  return match(place)
    .with({ kind: 'site' }, (site) => (site.hasSubdomains ? `*.${site.host}` : dropWWW(site.host)))
    .with({ kind: 'mail-domain' }, (mail) =>
      mail.hasSubdomains ? `@*.${mail.host}` : `@${mail.host}`,
    )
    .with({ kind: 'address' }, (address) => `${address.local}@${address.host}`)
    .with({ kind: 'number' }, (number) => `+${number.digits}`)
    .exhaustive();
}
